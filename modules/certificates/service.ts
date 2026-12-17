// Certificate workflow. Eligibility is NOT stored: it is read from v_certificate_eligibility every time (P6).
import { durationLabel } from '@/lib/course-duration'
import { emitCertificate } from '@/modules/integrations/webhooks'
import { and, eq, sql, type SQL } from 'drizzle-orm'
import { audit } from '@/lib/audit'
import { log } from '@/lib/log'
import { assertCan, can } from '@/lib/auth/permissions'
import { certHash, certificateSigned, hashMatches } from '@/lib/certificate-hash'
import { branches, certificateRequests, certificates, courses, departments, lookups, persons, registrations } from '@/lib/db/schema'
import { withSystem, type Actor, type Tx } from '@/lib/db/withTenant'
import { eligibilityOf, withHashJoins } from '@/lib/db/hash-joins'
import { nextCertNo } from '@/lib/numbering'
import { cleanSignature } from '@/lib/signature-clean'
import { authorisedSignatureInfo, getSignatureChoice, signatureImage } from '@/modules/catalog/categories'
import type { ListQuery } from '@/lib/list-query'
import { cleanQuery, inRange } from '@/lib/list-query-sql'
import { namedProject } from '@/lib/project-title'
import { findLegacyCertificateIn, legacyHref } from './legacy'
import { certificateDurationChoices, type CertDurationKey } from './duration'
import { onlineOnly, studentListScope } from '@/modules/academics/trainer-board'

const inr = (paise: number) => '₹' + (paise / 100).toLocaleString('en-IN')

export type Eligibility = {
  registrationId: string
  eligible: boolean
  reasons: string[] // exact blockers shown to the student/staff
  feeBalance: number
  attendancePct: number
  minAttendancePct: number
  sessionsTotal: number
  capstoneOk: boolean
  /** the course's expected finish date (null = not known) and whether it has come */
  courseEnd: string | null
  courseEnded: boolean
  /** syllabus topics complete (trainer and student both ticked); total 0 = nothing to check */
  syllabusCovered: number
  syllabusTotal: number
}

type EligibilityRow = {
  fee_balance: number; attendance_pct: number; min_attendance_pct: number; sessions_total: number; capstone_ok: boolean; registration_status: string
  course_end: string | null; course_ended: boolean; syllabus_covered: number; syllabus_total: number; syllabus_done: boolean
}
const ELIGIBILITY_COLS = sql`fee_balance, attendance_pct, min_attendance_pct, sessions_total, capstone_ok, registration_status, course_end::text as course_end, course_ended, syllabus_covered, syllabus_total, syllabus_done`
const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

/** The single definition of "what is blocking this certificate" (used by the detail check and the list). */
function eligibilityFrom(registrationId: string, r: EligibilityRow): Eligibility {
  const reasons: string[] = []
  if (r.registration_status !== 'active' && r.registration_status !== 'completed') reasons.push(`Registration is ${r.registration_status.replace('_', ' ')}`)
  if (r.fee_balance > 0) reasons.push(`Fees: ${inr(r.fee_balance)} pending`)
  if (r.sessions_total === 0) reasons.push('Attendance: no classes recorded yet')
  else if (r.attendance_pct < r.min_attendance_pct) reasons.push(`Attendance: ${r.attendance_pct}% (need ${r.min_attendance_pct}%)`)
  if (!r.capstone_ok) reasons.push('Capstone project: not approved by trainer')
  if (!r.course_ended) reasons.push(`Course duration: not over yet (ends ${r.course_end ? day(r.course_end) : '—'})`)
  if (!r.syllabus_done) reasons.push(`Syllabus: ${r.syllabus_covered} of ${r.syllabus_total} topics done (marked by both the trainer and the student)`)
  return {
    registrationId, eligible: reasons.length === 0, reasons, feeBalance: r.fee_balance, attendancePct: r.attendance_pct,
    minAttendancePct: r.min_attendance_pct, sessionsTotal: r.sessions_total, capstoneOk: r.capstone_ok,
    courseEnd: r.course_end, courseEnded: r.course_ended, syllabusCovered: r.syllabus_covered, syllabusTotal: r.syllabus_total,
  }
}

/** Head office and branch managers need no accounts step: when they request or issue, the fees are cleared by them. */
export const skipsAccounts = (a: Actor) => can(a, 'create', 'certificate') && can(a, 'clear', 'certificate')

export async function getEligibility(tx: Tx, registrationId: string): Promise<Eligibility> {
  const res = await tx.execute<EligibilityRow>(sql`select ${ELIGIBILITY_COLS} from v_certificate_eligibility where registration_id = ${registrationId}`)
  if (!res.rows[0]) throw new Error('Registration not found')
  return eligibilityFrom(registrationId, res.rows[0])
}

export type CertWording = { course: string; tools: string[]; toolsLabel: 'Tools' | 'Modules' }

/**
 * What a certificate prints by default: the course's name and its tools (the course's skills list) — or, for a
 * customized course, its own title and its modules.
 */
export async function certificateWording(tx: Tx, registrationId: string): Promise<CertWording | null> {
  const [r] = (await tx.execute<{ course: string | null; custom_title: string | null; dept: string | null; skills: string | null; custom: { modules?: { name?: string }[] } | null }>(sql`
    select c.title as course, r.custom_course_title as custom_title, d.name as dept, c.skills, r.custom_course as custom
    from registrations r left join courses c on c.id = r.course_id left join departments d on d.id = r.department_id where r.id = ${registrationId}`)).rows
  if (!r) return null
  const modules = (r.custom?.modules ?? []).map((m) => m.name?.trim()).filter((x): x is string => !!x)
  if (r.custom_title || modules.length) return { course: r.custom_title ?? r.course ?? r.dept ?? 'Course', tools: modules, toolsLabel: 'Modules' }
  return { course: r.course ?? r.dept ?? 'Course', tools: splitTools(r.skills ?? ''), toolsLabel: 'Tools' }
}
/** "AutoCAD, Revit; 3ds Max" or one per line -> a clean list (at most 12, each 60 characters). */
export const splitTools = (s: string) => [...new Set(s.split(/[\n,;]+/).map((x) => x.trim().replace(/\s+/g, ' ').slice(0, 60)).filter(Boolean))].slice(0, 12)

/** A different name / tools for this certificate, asked for with the request (staff only; null = the course's own). */
export type CertWordingInput = { courseTitle?: string | null; tools?: string | string[] | null }

export async function requestCertificate(tx: Tx, actor: Actor, registrationId: string, wording?: CertWordingInput) {
  assertCan(actor, 'create', 'certificate')
  const [reg] = await tx.select().from(registrations).where(eq(registrations.id, registrationId))
  if (!reg) throw new Error('Registration not found')
  // a revoked certificate does not count: the student can be issued a new one
  const [issued] = await tx.select({ id: certificates.id }).from(certificates).where(and(eq(certificates.registrationId, registrationId), eq(certificates.isRevoked, false)))
  if (issued) throw new Error('A certificate has already been issued for this registration')
  const [open] = await tx.select({ id: certificateRequests.id }).from(certificateRequests).where(and(eq(certificateRequests.registrationId, registrationId), eq(certificateRequests.status, 'pending')))
  if (open) throw new Error('A request is already pending')
  const el = await getEligibility(tx, registrationId)
  // asked for only when everything is done: fees, attendance, project, the course's time and its syllabus
  if (!el.eligible) throw new Error(`Not ready for the certificate yet: ${el.reasons.join('; ')}`)
  // the wording only when it differs from the course's own (a student asking from the portal cannot change it)
  const def = await certificateWording(tx, registrationId)
  const title = actor.role !== 'student' ? wording?.courseTitle?.trim().replace(/\s+/g, ' ').slice(0, 150) || null : null
  const tools = actor.role !== 'student' && wording?.tools != null ? (Array.isArray(wording.tools) ? splitTools(wording.tools.join('\n')) : splitTools(wording.tools)) : null
  const certCourseTitle = title && title !== def?.course ? title : null
  const certTools = tools && tools.join('|') !== (def?.tools ?? []).join('|') ? tools : null
  const [req] = await tx
    .insert(certificateRequests)
    .values({ branchId: reg.branchId, registrationId, requestedBy: actor.userId, blockingReasons: el.reasons, certCourseTitle, certTools,
      // asked by head office or the branch manager with nothing due: no need to wait for accounts
      ...(skipsAccounts(actor) && el.feeBalance <= 0 ? { feeClearedBy: actor.userId, feeClearedAt: new Date() } : {}) })
    .returning()
  await audit(tx, actor, { action: 'request', entity: 'certificate_request', entityId: req.id, after: { eligible: el.eligible, reasons: el.reasons, feesCleared: !!req.feeClearedAt, courseTitle: certCourseTitle, tools: certTools } })
  return { request: req, eligibility: el }
}

/** Accounts step: confirms nothing is due on a pending request. Only then can the certificate be issued. */
export async function clearCertificateFees(tx: Tx, actor: Actor, requestId: string) {
  assertCan(actor, 'clear', 'certificate')
  const [req] = await tx.select().from(certificateRequests).where(eq(certificateRequests.id, requestId)).for('update')
  if (!req) throw new Error('Request not found')
  if (req.status !== 'pending') throw new Error(`Request is already ${req.status}`)
  if (req.feeClearedAt) throw new Error('Fees are already cleared for this request')
  const el = await getEligibility(tx, req.registrationId)
  if (el.feeBalance > 0) throw new Error(`Cannot clear: ${inr(el.feeBalance)} is still due`)
  await tx.update(certificateRequests).set({ feeClearedBy: actor.userId, feeClearedAt: new Date() }).where(eq(certificateRequests.id, req.id))
  await audit(tx, actor, { action: 'clear_fees', entity: 'certificate_request', entityId: req.id })
}

/**
 * Issue (counselor / manager). Needs the accounts clearance - except from head office or the branch manager, whose
 * issuing clears the fees too - and re-checks eligibility now: the request-time snapshot is not trusted.
 */
export async function approveCertificate(tx: Tx, actor: Actor, requestId: string, opts: { issuedAt?: Date; duration?: CertDurationKey } = {}) {
  assertCan(actor, 'approve', 'certificate')
  // another issue date (e.g. the course's end): head office only, never in the future (override.ts checks both)
  const [req] = await tx.select().from(certificateRequests).where(eq(certificateRequests.id, requestId)).for('update')
  if (!req) throw new Error('Request not found')
  if (req.status !== 'pending') throw new Error(`Request is already ${req.status}`)
  if (!req.feeClearedAt && !skipsAccounts(actor)) throw new Error('Accounts has not cleared the fees for this request yet')
  const el = await getEligibility(tx, req.registrationId)
  if (!el.eligible) throw new Error(`Not eligible: ${el.reasons.join('; ')}`)
  if (!req.feeClearedAt) {
    await tx.update(certificateRequests).set({ feeClearedBy: actor.userId, feeClearedAt: new Date() }).where(eq(certificateRequests.id, req.id))
    await audit(tx, actor, { action: 'clear_fees', entity: 'certificate_request', entityId: req.id, after: { by: 'issuer' } })
  }

  // the length it prints, as chosen at issue: the course's ("4 months") or at the student's class hours ("2 months"),
  // with the course period from the joining date to that length on. Not chosen (bulk issue, older callers): as before.
  let length: { durationText: string; endedOn: string | null } | null = null
  if (opts.duration) {
    const pick = (await certificateDurationChoices(tx, req.registrationId)).choices.find((c) => c.key === opts.duration)
    if (!pick && opts.duration === 'class') throw new Error('This student studied at the usual class hours: the certificate prints the course length')
    if (pick) length = { durationText: pick.label, endedOn: pick.endsOn || null }
  }

  const [branch] = await tx.select().from(branches).where(eq(branches.id, req.branchId))
  const issuedAt = opts.issuedAt ?? new Date()
  const certNo = await nextCertNo(tx, req.branchId, branch.certCode ?? branch.code, issuedAt) // the branch's certificate code (defaults to its branch code)
  const [cert] = await tx
    .insert(certificates)
    .values({
      certNo, branchId: req.branchId, registrationId: req.registrationId, requestId: req.id, issuedAt, issuedBy: actor.userId, verificationHash: certHash(certNo, req.registrationId, issuedAt),
      // the words it prints, frozen now: the request's own, else the course's
      ...(await (async () => {
        const def = await certificateWording(tx, req.registrationId)
        return { courseTitle: req.certCourseTitle ?? def?.course ?? null, tools: req.certTools ?? def?.tools ?? [], toolsLabel: req.certTools ? 'Tools' : def?.toolsLabel ?? 'Tools' }
      })()),
      ...(length ?? {}),
    })
    .returning()
  await tx.update(certificateRequests).set({ status: 'approved', decidedBy: actor.userId, decidedAt: new Date() }).where(eq(certificateRequests.id, req.id))
  // no course end date was set: the course ended on the issue day (what the certificate prints), for every list too
  await tx.execute(sql`update registrations set expected_end_date = (${issuedAt}::timestamptz at time zone 'Asia/Kolkata')::date where id = ${req.registrationId} and expected_end_date is null`)
  await audit(tx, actor, { action: 'issue', entity: 'certificate', entityId: cert.id, after: { certNo, ...(length ?? {}) } })
  await emitCertificate(tx, cert.id)
  return cert
}

export async function rejectCertificate(tx: Tx, actor: Actor, requestId: string, reason: string) {
  assertCan(actor, 'reject', 'certificate')
  if (!reason.trim()) throw new Error('A reason is required')
  const [req] = await tx.select().from(certificateRequests).where(eq(certificateRequests.id, requestId)).for('update')
  if (!req) throw new Error('Request not found')
  if (req.status !== 'pending') throw new Error(`Request is already ${req.status}`)
  await tx.update(certificateRequests).set({ status: 'rejected', decidedBy: actor.userId, decidedAt: new Date(), rejectionReason: reason }).where(eq(certificateRequests.id, requestId))
  await audit(tx, actor, { action: 'reject', entity: 'certificate_request', entityId: requestId, after: { reason } })
}

/** Only head office revokes (the database checks it too). The certificate stays on record and its verify link says
 * REVOKED; the student no longer sees it, and the branch can request and issue a new one (a new number). */
export const mayRevokeCertificate = (actor: Actor) => can(actor, 'delete', 'certificate')
export async function revokeCertificate(tx: Tx, actor: Actor, certificateId: string, reason: string) {
  if (!mayRevokeCertificate(actor)) throw new Error('Only head office can revoke a certificate')
  const why = reason.trim()
  if (why.length < 3) throw new Error('A reason is required')
  const [old] = await tx.select().from(certificates).where(eq(certificates.id, certificateId)).for('update')
  if (!old) throw new Error('Certificate not found')
  if (old.isRevoked) throw new Error('This certificate is already revoked')
  const [c] = await tx.update(certificates).set({ isRevoked: true, revokedReason: why.slice(0, 500), revokedAt: new Date(), revokedBy: actor.userId }).where(eq(certificates.id, certificateId)).returning()
  await audit(tx, actor, { action: 'revoke', entity: 'certificate', entityId: c.id, after: { certNo: c.certNo, reason: c.revokedReason } })
  return c
}

export type CertOverviewRow = {
  registrationId: string; regNo: string; name: string; course: string
  /** the registration's status: active, on hold, discontinued, completed, transferred */
  status: string
  /** on hold / discontinued: the reason given */
  statusNote: string | null
  eligibility: Eligibility
  requestId: string | null; requestStatus: string | null; feeCleared: boolean
  certificateId: string | null; certNo: string | null; verificationHash: string | null; revoked: boolean
  hasLogin: boolean; email: string | null
  /** the portal login, for whoever looks after logins (reset its password, turn it off / on); null otherwise */
  login: { userId: string; active: boolean } | null
  /** the fee (paise), only with "See their fees" (registration:money) */
  fee: { total: number; paid: number; balance: number } | null
  /** phone, only with the personal-details tick */
  phone: string | null
  joined: string; ends: string | null
  /** The student's documents: project certificate and internship letters only when the registration includes them. */
  projectCertificate: boolean
  internship: { offer: boolean; completion: boolean; offerIssued: boolean; completionIssued: boolean; completionRequested: boolean }
  /** the batches the student is in now (a 3-hour student can be in two), each with its trainer */
  batches: { name: string; trainer: string | null; hasTrainer: boolean; online: boolean; time: string | null }[]
  /** the student's branch (filled when the list spans branches: the Online Academic Manager, head office) */
  branch: string | null
}

const LAST_REQUEST = sql`left join lateral (select q.id, q.status, q.fee_cleared_at is not null as cleared from certificate_requests q where q.registration_id = r.id order by q.requested_at desc, (q.status = 'pending') desc limit 1) rq on true`
const LAST_CERTIFICATE = sql`left join lateral (select x.* from certificates x where x.registration_id = r.id order by x.is_revoked, x.issued_at desc limit 1) ce on true`
const CERT_FROM = sql`
    from registrations r
    join persons p on p.id = r.person_id
    join departments d on d.id = r.department_id
    left join courses c on c.id = r.course_id
    ${eligibilityOf('e')}
    ${LAST_REQUEST}
    ${LAST_CERTIFICATE}
    left join lateral (select i.offer_issued_at, i.completed_at, i.status, i.wants_offer from internships i where i.registration_id = r.id and i.status <> 'cancelled' order by i.created_at desc limit 1) it on true`

export const ELIGIBLE = sql`(e.registration_status in ('active', 'completed') and e.fee_balance <= 0 and e.sessions_total > 0 and e.attendance_pct >= e.min_attendance_pct and e.capstone_ok and e.course_ended and e.syllabus_done)`

const CERT_SORTS: Record<string, string> = {
  name: "lower(trim(p.first_name || ' ' || coalesce(p.last_name, '')))", reg: 'r.reg_no', attendance: 'e.attendance_pct',
  enrolled: 'r.enrollment_date', balance: 'fb.balance',
}

/**
 * One page of registrations with eligibility (from the view) + latest request + certificate. First which students are on the
 * page (only what the filters and the order look at), then everything about those few: working eligibility out (fees,
 * attendance, syllabus) for a whole branch to show 25 of them took 5 seconds.
 * Filters (query.f): cert (eligible|blocked|pending|issued|revoked), status (registration), dept. Date range = enrolment date.
 * Sort: name, reg, attendance, enrolled, balance.
 */
export async function certificatePage(tx: Tx, actor: Actor, opts: { q?: string; limit?: number; offset?: number; query?: ListQuery; summary?: boolean } = {}): Promise<{ rows: CertOverviewRow[]; total: number; summary?: { total: number; eligible: number; awaiting: number; issued: number } }> {
  const money = can(actor, 'money', 'registration')
  assertCan(actor, 'read', 'certificate')
  const c = cleanQuery({ ...opts.query, q: opts.query?.q ?? opts.q })
  const parts = [studentListScope(actor)]
  const spans = onlineOnly(actor) || (actor.role === 'super_admin' && !actor.branchId) // the list spans branches: say whose
  // the search also finds a batch or a trainer by name
  const inBatch = (cond: SQL) => sql`exists (select 1 from batch_members bm join batches bb on bb.id = bm.batch_id where bm.registration_id = r.id and bb.is_active and bb.deleted_at is null and ${cond})`
  if (c.like) parts.push(sql`(p.first_name ilike ${c.like} or p.last_name ilike ${c.like} or trim(p.first_name || ' ' || coalesce(p.last_name, '')) ilike ${c.like} or p.phone ilike ${c.like} or r.reg_no ilike ${c.like} or ce.cert_no ilike ${c.like}
    or ${inBatch(sql`(bb.name ilike ${c.like} or exists (select 1 from users bu where bu.id = bb.trainer_id and bu.name ilike ${c.like}))`)})`)
  const batch = c.one(['in', 'none'] as const, 'batch')
  if (batch === 'in') parts.push(inBatch(sql`true`))
  if (batch === 'none') parts.push(sql`not ${inBatch(sql`true`)}`)
  if (c.id('trainer')) parts.push(inBatch(sql`bb.trainer_id = ${c.id('trainer')}`))
  const cert = c.one(['eligible', 'blocked', 'pending', 'issued', 'revoked'] as const, 'cert')
  if (cert === 'issued') parts.push(sql`ce.id is not null and not ce.is_revoked`)
  if (cert === 'revoked') parts.push(sql`ce.is_revoked`)
  if (cert === 'pending') parts.push(sql`ce.id is null and rq.status = 'pending'`)
  if (cert === 'eligible') parts.push(sql`ce.id is null and ${ELIGIBLE}`)
  if (cert === 'blocked') parts.push(sql`ce.id is null and not ${ELIGIBLE}`)
  const status = c.one(['active', 'on_hold', 'discontinued', 'completed', 'transferred'] as const, 'status')
  if (status) parts.push(sql`r.status = ${status}`)
  if (c.id('dept')) parts.push(sql`r.department_id = ${c.id('dept')}`)
  const range = inRange(sql`r.enrollment_date`, c.from, c.to)
  if (range) parts.push(range)
  const where = sql.join(parts, sql` and `)
  const order = sql.raw(Object.hasOwn(CERT_SORTS, c.sort) ? `${CERT_SORTS[c.sort]} ${c.dir} nulls last, r.id` : 'r.created_at desc, r.id')
  // what picking the students reads besides the student: the request, the certificate, the eligibility
  const byElig = cert === 'eligible' || cert === 'blocked' || c.sort === 'attendance'
  const byBalance = c.sort === 'balance'
  const pickFrom = sql`
    from registrations r
    join persons p on p.id = r.person_id
    ${byElig ? sql`join v_certificate_eligibility e on e.registration_id = r.id` : sql``}
    ${byBalance ? sql`join v_fee_balance fb on fb.registration_id = r.id` : sql``}
    ${cert || c.like ? sql`${LAST_REQUEST} ${LAST_CERTIFICATE}` : sql``}`
  const ids = (await withHashJoins(tx, () => tx.execute<{ id: string }>(sql`
    select r.id ${pickFrom} join departments d on d.id = r.department_id where ${where}
    order by ${order} limit ${opts.limit ?? 25} offset ${opts.offset ?? 0}`))).rows.map((r) => r.id)
  const idList = `{${ids.join(',')}}`
  const res = await tx.execute<EligibilityRow & {
    id: string; reg_no: string; name: string; course: string; req_id: string | null; req_status: string | null; req_cleared: boolean | null
    cert_id: string | null; cert_no: string | null; hash: string | null; revoked: boolean | null; user_id: string | null; login_active: boolean | null; email: string | null
    joined: string; ends: string | null; project_certificate: boolean; internship_offer: boolean; internship_completion: boolean
    offer_issued: boolean; completion_issued: boolean; completion_requested: boolean; has_intern: boolean; wants_offer: boolean | null
    status_note: string | null; total_fee: number | null; fee_paid: number | null; phone: string | null
    batches: { name: string; trainer: string | null; has_trainer: boolean; online: boolean; start: string | null; end: string | null; timing: string | null }[] | null; branch: string | null
  }>(sql`
    select r.id, r.reg_no, trim(p.first_name || ' ' || coalesce(p.last_name, '')) as name, coalesce(c.title, r.custom_course_title, d.name) as course,
      e.fee_balance, e.attendance_pct, e.min_attendance_pct, e.sessions_total, e.capstone_ok, e.registration_status,
      e.course_end::text as course_end, e.course_ended, e.syllabus_covered, e.syllabus_total, e.syllabus_done,
      rq.id as req_id, rq.status as req_status, rq.cleared as req_cleared, ce.id as cert_id, ce.cert_no, ce.verification_hash as hash, ce.is_revoked as revoked,
      p.user_id, (select lu.is_active from users lu where lu.id = p.user_id) as login_active, p.email, coalesce(r.joining_date, r.enrollment_date)::text as joined, r.expected_end_date::text as ends,
      r.project_certificate, r.internship_offer, r.internship_completion, it.status is not null as has_intern, it.wants_offer,
      ${money ? sql`r.total_fee, (select coalesce(-sum(x.amount) filter (where x.entry_type in ('payment', 'adjustment', 'refund')), 0)::int from fee_ledger x where x.registration_id = r.id) as fee_paid,` : sql`null::int as total_fee, null::int as fee_paid,`}
      ${can(actor, 'pii', 'registration') ? sql`p.phone,` : sql`null::text as phone,`}
      (select json_agg(json_build_object('name', b.name, 'trainer', tu.name, 'has_trainer', b.trainer_id is not null, 'online', b.is_online,
          'start', to_char(b.start_time, 'HH24:MI'), 'end', to_char(b.end_time, 'HH24:MI'), 'timing', b.timing) order by b.start_time nulls last, b.name)
        from batch_members m join batches b on b.id = m.batch_id left join users tu on tu.id = b.trainer_id
        where m.registration_id = r.id and b.is_active and b.deleted_at is null) as batches,
      (select br.name from branches br where br.id = r.branch_id) as branch,
      it.offer_issued_at is not null as offer_issued, it.completed_at is not null as completion_issued, it.status = 'completion_requested' as completion_requested,
      -- why it is on hold / discontinued (the remark given with the latest change to the current status)
      case when r.status in ('on_hold', 'discontinued') then (select e2.note from registration_events e2 where e2.registration_id = r.id and e2.to_status = r.status and e2.from_status is distinct from e2.to_status order by e2.at desc limit 1) end as status_note
    ${CERT_FROM}
    where r.id = any(${idList}::uuid[])
    order by array_position(${idList}::uuid[], r.id)`)
  const valid = sql`exists (select 1 from certificates x where x.registration_id = r.id and not x.is_revoked)`
  const [counted] = (await withHashJoins(tx, () => tx.execute<{ n: number; awaiting?: number; issued?: number }>(sql`select count(*)::int as n
      ${opts.summary ? sql`,
        count(*) filter (where not ${valid} and exists (select 1 from certificate_requests q where q.registration_id = r.id and q.status = 'pending'))::int as awaiting,
        count(*) filter (where ${valid})::int as issued` : sql``}
      ${pickFrom} where ${where}`))).rows
  // summary: the same count also recounts the Students cards (Summaries['students']) for this search and these filters;
  // "eligible" works eligibility out, so only for the students who could be: studying or completed, no certificate yet
  const eligible = !opts.summary ? 0 : Number((await withHashJoins(tx, () => tx.execute<{ n: number }>(sql`select count(*)::int as n
      ${pickFrom} ${byElig ? sql`` : sql`join v_certificate_eligibility e on e.registration_id = r.id`}
      where ${where} and r.status in ('active', 'completed') and not ${valid} and ${ELIGIBLE}`))).rows[0]?.n ?? 0)
  const n = Number(counted.n)
  return {
    total: n,
    ...(opts.summary ? { summary: { total: n, eligible, awaiting: Number(counted.awaiting ?? 0), issued: Number(counted.issued ?? 0) } } : {}),
    rows: res.rows.map((r) => ({
      registrationId: r.id, regNo: r.reg_no, name: r.name, course: r.course, status: r.registration_status, statusNote: r.status_note,
      // the fee amount only with "See their fees": otherwise 1 when something is due (the reasons just say "Fees pending")
      eligibility: money ? eligibilityFrom(r.id, r) : { ...eligibilityFrom(r.id, { ...r, fee_balance: r.fee_balance > 0 ? 1 : 0 }), reasons: eligibilityFrom(r.id, r).reasons.map((x) => (x.startsWith('Fees:') ? 'Fees pending' : x)) },
      requestId: r.req_id, requestStatus: r.req_status, feeCleared: !!r.req_cleared, certificateId: r.cert_id, certNo: r.cert_no, verificationHash: r.hash, revoked: r.revoked ?? false,
      hasLogin: !!r.user_id, login: r.user_id && (can(actor, 'password', 'user') || can(actor, 'status', 'user')) ? { userId: r.user_id, active: r.login_active !== false } : null, email: can(actor, 'pii', 'registration') || can(actor, 'create', 'user') ? r.email : null, joined: r.joined,
      fee: money ? { total: Number(r.total_fee ?? 0), paid: Number(r.fee_paid ?? 0), balance: Number(r.fee_balance ?? 0) } : null, phone: r.phone, ends: r.ends, projectCertificate: !!r.project_certificate,
      internship: {
        offer: !!r.internship_offer || (!!r.has_intern && !!r.wants_offer), completion: !!r.internship_completion || !!r.has_intern,
        offerIssued: !!r.offer_issued, completionIssued: !!r.completion_issued, completionRequested: !!r.completion_requested,
      },
      batches: (r.batches ?? []).map((b) => ({ name: b.name, trainer: b.trainer, hasTrainer: b.has_trainer, online: b.online, time: b.start ? `${t12(b.start)}${b.end ? ` – ${t12(b.end)}` : ''}` : b.timing })),
      branch: spans ? r.branch : null,
    })),
  }
}

const t12 = (t: string) => { const [h, m] = t.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}` }

/** Everything (no paging). Fine for a student's own portal and for tests; the staff screen uses certificatePage. */
export async function certificateOverview(tx: Tx, actor: Actor): Promise<CertOverviewRow[]> {
  return (await certificatePage(tx, actor, { limit: 100000 })).rows
}

/** The signatures a certificate carries: the course one per the head office choice; the project one only the category head. */
export type CertSignatures = {
  course: CertSigner[]
  project: CertSigner[]
  /** each signature on its own, for the course completion design (the authorised signatory and the department head) */
  authorisedImage: string | null; authorisedTitle: string | null; headImage: string | null
}
/** The brand as the certificate writes it in a sentence: "Techcadd", never "TechCADD" / "TECHCADD". */
const brandCase = (s: string | null) => (s ?? '').replace(/techcadd/gi, 'Techcadd').trim()
/** The authorised signatory is the MD: a plain "Authorised Signatory" (or none) prints as "Authorised Signatory (MD)". */
const mdTitle = (t: string) => (!t || /^authori[sz]ed signatory$/i.test(t) ? 'Authorised Signatory (MD)' : t)
export type CertSigner = { image: string | null; name: string | null; title: string }

export type Verification =
  | { found: false }
  | {
      found: true; revoked: boolean; certNo: string; name: string; course: string; branch: string; issuedAt: string; revokedReason: string | null
      // for the two certificate designs (course completion, and the project certificate when the registration includes one)
      projectCertificate: boolean; department: string; joined: string; ended: string | null; durationWeeks: number | null; hours: number | null; modules: string[]
      /** the course's length as head office set it ("3 months", "120 hours"): printed instead of the time studied; null = not set */
      durationLabel: string | null
      /** the last day of the course period it prints ("Course to", set when correcting it); null = the issue date */
      courseTo: string | null
      /** the heading of that list: 'Tools' or 'Modules' (a customized course) */
      toolsLabel: string
      /** the capstone project as the trainer approved it (for the project certificate); title null while unnamed */
      project: { title: string | null; tools: string[] } | null
      signatures: CertSignatures
      /** for the course completion design: who the student is, how they studied, and the two signatures */
      sheet: {
        father: string | null; gender: string | null; regNo: string; mode: string | null; serial: string
        authorised: { image: string | null; title: string }; head: { image: string | null; title: string }
      }
    }

/**
 * The public "Verify a certificate" page (/verify): the certificate a number belongs to — a certificate number, the
 * student's registration number (new or old system), or a seminar / workshop certificate number (EV-…). Returns where its
 * verification page is, or null. Only issued certificates are found: a registration with none gives the same null as a
 * number that does not exist, so the page tells nobody which students exist.
 * Typed without its dashes / slashes (REG2026TST400001 for REG-2026-TST40-0001) it is still found, but only when exactly
 * one student's number matches that way: a loosely typed number never opens someone else's certificate.
 */
export async function findCertificateByNumber(raw: string): Promise<{ href: string } | null> {
  const q = raw.trim().replace(/\s+/g, '').toUpperCase().slice(0, 60)
  const bare = q.replace(/[^A-Z0-9]/g, '') // the number's letters and digits only
  if (bare.length < 3) return null
  const loose = (col: SQL) => sql`regexp_replace(upper(${col}), '[^A-Z0-9]', '', 'g')`
  return withSystem(async (tx) => {
    if (/^EV\d{8}$/.test(bare)) {
      const ev = (await tx.execute<{ hash: string }>(sql`select hash from event_participants where upper(cert_no) = ${q} or ${loose(sql`cert_no`)} = ${bare} limit 2`)).rows
      return ev.length === 1 ? { href: `/e/c/${ev[0].hash}` } : null
    }
    // the newest certificate that stands, else the newest (a revoked one is shown as revoked)
    const pick = (where: SQL) => tx.execute<{ hash: string; reg: string }>(sql`
      select ce.verification_hash as hash, r.id as reg from certificates ce join registrations r on r.id = ce.registration_id
      where ${where} order by ce.is_revoked, ce.issued_at desc limit 20`)
    const exact = (await pick(sql`upper(ce.cert_no) = ${q} or upper(replace(r.reg_no, ' ', '')) = ${q} or upper(replace(coalesce(r.legacy_reg_no, ''), ' ', '')) = ${q}`)).rows
    if (exact.length) return { href: `/verify/${exact[0].hash}` }
    const near = (await pick(sql`${loose(sql`ce.cert_no`)} = ${bare} or ${loose(sql`r.reg_no`)} = ${bare} or ${loose(sql`coalesce(r.legacy_reg_no, '')`)} = ${bare}`)).rows
    if (near.length) return new Set(near.map((x) => x.reg)).size === 1 ? { href: `/verify/${near[0].hash}` } : null
    // a certificate of the old system (no certificate row here): the old number, typed exactly or (one match only) loosely
    if ((await findLegacyCertificateIn(tx, q)).found) return { href: legacyHref(q) }
    const old = (await tx.execute<{ no: string }>(sql`
      select distinct regexp_replace(upper(coalesce(legacy_reg_no, reg_no)), '-[0-9]+$', '') as no from registrations
      where (legacy_data is not null or legacy_reg_no is not null) and deleted_at is null and ${loose(sql`coalesce(legacy_reg_no, reg_no)`)} = ${bare} limit 2`)).rows
    return old.length === 1 && (await findLegacyCertificateIn(tx, old[0].no)).found ? { href: legacyHref(old[0].no) } : null
  })
}

/** Public check (no login): the certificate whose link this is. */
export const verifyCertificate = (hash: string): Promise<Verification> => withSystem(async (tx) => {
  // a deleted registration's certificate still answers (as REVOKED): its registration must stay readable here
  await tx.execute(sql`select set_config('app.show_deleted', 'on', true)`)
  return verifyCertificateIn(tx, hash)
})

export async function verifyCertificateIn(tx: Tx, hash: string): Promise<Verification> {
  if (!/^[0-9a-f]{64}$/.test(hash)) return { found: false }
  {
    const [found] = await tx.select().from(certificates).where(eq(certificates.verificationHash, hash))
    if (!found || !hashMatches(found.verificationHash, hash)) return { found: false } as const
    // A certificate in the database is answered for, always: one brought in from outside (an import, a number changed by
    // hand) is not "Not found" for the student holding its link; it is only logged, for head office to look into.
    // An issue date that cannot be read (bad data) still shows the certificate, dated today.
    const readable = (d: unknown): d is Date => d instanceof Date && !Number.isNaN(d.getTime())
    const c = { ...found, issuedAt: readable(found.issuedAt) ? found.issuedAt : new Date() }
    if (!readable(found.issuedAt) || !certificateSigned(c)) log.warn('certificate.unsigned_link', { certNo: c.certNo, issuedAtReadable: readable(found.issuedAt) })
    const [row] = await tx
      .select({
        first: persons.firstName, last: persons.lastName, course: sql<string | null>`coalesce(${courses.title}, ${registrations.customCourseTitle})`, dept: departments.name, branch: branches.name,
        project: registrations.projectCertificate, joined: sql<string>`coalesce(${registrations.joiningDate}, ${registrations.enrollmentDate})::text`, ended: sql<string | null>`${registrations.expectedEndDate}::text`,
        weeks: sql<number | null>`coalesce(${courses.durationWeeks}, (${registrations.customCourse}->>'durationWeeks')::int)`, hours: registrations.courseHours, custom: registrations.customCourse, durValue: courses.durationValue, durUnit: courses.durationUnit,
        // the name frozen at issue was a duplicate course since merged into this one: the kept name is shown. Never for a
        // name typed by hand: corrected (Edit / Correct) or asked for in the request, it prints as typed
        mergedName: sql<boolean>`exists (select 1 from courses m where m.merged_into = ${courses.id} and lower(trim(m.title)) = lower(trim(${c.courseTitle ?? ''})))
          and not exists (select 1 from audit_logs a where a.entity = 'certificate' and a.entity_id = ${c.id} and a.action in ('correct', 'correct_after_print', 'cert_fix_wording'))
          and not exists (select 1 from certificate_requests q where q.id = ${c.requestId} and q.cert_course_title is not null)`,
        deptId: departments.id, headName: departments.headName,
        father: persons.fatherName, gender: persons.gender, regNo: registrations.regNo, mode: lookups.value,
      })
      .from(registrations)
      .innerJoin(persons, eq(persons.id, registrations.personId))
      .innerJoin(departments, eq(departments.id, registrations.departmentId))
      .innerJoin(branches, eq(branches.id, registrations.branchId))
      .leftJoin(courses, eq(courses.id, registrations.courseId))
      .leftJoin(lookups, eq(lookups.id, registrations.classModeId))
      .where(eq(registrations.id, c.registrationId))
    // its student record is gone (it cannot be, while the certificate is there): "Not found", not a crash
    if (!row) { log.warn('certificate.no_registration', { certNo: c.certNo }); return { found: false } as const }
    // the serial printed top left: TCD/<this certificate's place among the year's certificates, every branch>/<yy>
    const [{ n, yy }] = (await tx.execute<{ n: number; yy: string }>(sql`
      select count(*)::int as n, to_char(${c.issuedAt}::timestamptz at time zone 'Asia/Kolkata', 'YY') as yy from certificates x
      where date_trunc('year', x.issued_at at time zone 'Asia/Kolkata') = date_trunc('year', ${c.issuedAt}::timestamptz at time zone 'Asia/Kolkata')
        and (x.issued_at, x.id) <= (${c.issuedAt}::timestamptz, ${c.id}::uuid)`)).rows
    const signatures = await certSignatures(tx, row.deptId, row.dept, row.headName)
    // the tools / modules it lists: the ones kept with the certificate; when it was issued with none (the course had no
    // skills yet), the course's current skills, or the modules of a customized course
    const wording = c.tools?.length ? null : await certificateWording(tx, c.registrationId)
    const [cap] = (await tx.execute<{ title: string; tools: string | null }>(sql`
      select title, tools from assessments where registration_id = ${c.registrationId} and kind = 'capstone' and approved_at is not null
      order by approved_at desc limit 1`)).rows
    return {
      found: true, revoked: c.isRevoked, revokedReason: c.revokedReason, certNo: c.certNo,
      // corrected before it was locked (modules/certificates/edit.ts): the issue date, course dates and hours it prints
      name: `${row.first} ${row.last ?? ''}`.trim(), course: (row.mergedName ? row.course : c.courseTitle) ?? row.course ?? row.dept, branch: row.branch,
      issuedAt: c.issuedOn ? new Date(`${c.issuedOn}T12:00:00+05:30`).toISOString() : c.issuedAt.toISOString(),
      projectCertificate: row.project, department: row.dept, joined: c.joinedOn ?? row.joined, ended: c.endedOn ?? row.ended, durationWeeks: row.weeks, hours: c.hours ?? row.hours, courseTo: c.endedOn ?? null, durationLabel: c.durationText ?? durationLabel(row.durValue, row.durUnit),
      modules: c.tools?.length ? c.tools : wording?.tools ?? [],
      toolsLabel: c.tools?.length ? c.toolsLabel ?? 'Tools' : wording?.toolsLabel ?? 'Tools',
      project: cap ? { title: namedProject(cap.title), tools: cap.tools ? cap.tools.split(',').map((t) => t.trim()).filter(Boolean) : [] } : null,
      signatures,
      sheet: {
        father: row.father, gender: row.gender, regNo: row.regNo, mode: row.mode ?? 'Offline' /* none set: Offline */, serial: `TCD/${n}/${yy}`,
        authorised: { image: signatures.authorisedImage, title: mdTitle(brandCase(signatures.authorisedTitle)) },
        head: { image: signatures.headImage, title: 'Head Department' },
      },
    } as const
  }
}

/** Who signs: the authorised signatory and/or the instructor (the head of the course's category), per Settings. */
async function certSignatures(tx: Tx, deptId: string, dept: string, headName: string | null): Promise<CertSignatures> {
  const choice = await getSignatureChoice(tx)
  const info = await authorisedSignatureInfo(tx)
  // the paper around a photographed signature is made transparent (lib/signature-clean.ts)
  const authorised: CertSigner = { image: cleanSignature(await signatureImage(tx, { authorised: true })), name: info?.name ?? null, title: info?.title || 'Authorised Signatory' }
  const instructor: CertSigner = { image: cleanSignature(await signatureImage(tx, { departmentId: deptId })), name: headName, title: `Instructor · ${dept}` }
  return {
    course: choice === 'authorised' ? [authorised] : choice === 'instructor' ? [instructor] : [authorised, instructor], project: [{ ...instructor, title: `Category Head · ${dept}` }],
    authorisedImage: authorised.image, authorisedTitle: info?.title ?? null, headImage: instructor.image,
  }
}
