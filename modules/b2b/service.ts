// B2B partners (migration 0116): businesses that send leads for a commission.
//  - Staff with the B2B ticks onboard partners (each gets a login, role b2b_partner), work the B2B inbox (send each lead
//    to a branch, where it becomes a normal lead, source "B2B"), and record payouts with proof.
//  - The partner earns their commission % (fixed on the lead when it arrives) of every rupee their students actually pay
//    (live payments: a reversed payment drops out). Expected = % of what the students still owe. Due = earned - paid out.
//  - The partner portal reads only the partner's own rows (partnerView*), by the partner id of the signed-in login.
import { randomBytes } from 'crypto'
import { and, eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import { audit } from '@/lib/audit'
import { hashPassword } from '@/lib/auth/password'
import { assertCan } from '@/lib/auth/permissions'
import { getConfig } from '@/lib/config/store'
import { b2bFeeSheets, b2bLeads, b2bPartners, branches, enquiries, enquiryEvents, lookups, courses, personOccupations, persons, userRoles, users } from '@/lib/db/schema'
import { withSystem, type Actor, type Tx } from '@/lib/db/withTenant'
import { nextEnquiryNo } from '@/lib/numbering'
import { upsertPerson } from '@/modules/people/upsert'
import { formatPhone, isValidPhone, normalizePhone, PHONE_ERROR } from '@/modules/people/phone'
import { aadhaarColumns } from '@/modules/people/aadhaar-store'
import { linkDetailsInput, type LinkDetails } from '@/modules/registrations/links'
import { readDocx, type DocBlock } from '@/lib/import/docx'

const uuid = z.string().uuid()
const opt = (max: number) => z.preprocess((v) => (v == null ? null : String(v).trim() || null), z.string().max(max).nullable()).optional()
const n = (v: unknown) => Number(v ?? 0)
/** On the given transaction (tests), else on the system connection (its own transaction). */
const sys = <T>(tx: Tx | undefined, fn: (t: Tx) => Promise<T>) => (tx ? fn(tx) : withSystem(fn))

/** The default commission % (Settings → B2B). */
export const defaultPct = async () => Number((await getConfig('b2b')).config.defaultPct) || 0
/** The % a partner earns now: their own, else the default. */
export const pctOf = async (p: { commissionPct: string | null }) => (p.commissionPct != null ? Number(p.commissionPct) : await defaultPct())

// ---- partners -----------------------------------------------------------------------------------------------------
const partnerInput = z.object({
  businessName: z.string().trim().min(2, 'Write the business name').max(150),
  contactPerson: z.string().trim().min(2, 'Write the contact person').max(100),
  phone: z.string().trim().refine(isValidPhone, PHONE_ERROR),
  email: z.string().trim().toLowerCase().email('Enter a valid e-mail (it is their login)'),
  address: opt(300), city: opt(80), state: opt(80), gstNo: opt(30), notes: opt(1000),
  /** empty: the default % */
  commissionPct: z.preprocess((v) => (v === '' || v == null ? null : Number(v)), z.number().min(0).max(100).nullable()).optional(),
})
export type PartnerInput = z.input<typeof partnerInput>

const newPassword = () => `${randomBytes(6).toString('base64url')}${randomBytes(2).readUInt16BE(0) % 90 + 10}!`

/** Adds a partner with their login. Returns the password, shown once. */
export async function createPartner(actor: Actor, raw: PartnerInput, on?: Tx) {
  assertCan(actor, 'create', 'b2b')
  const v = partnerInput.parse(raw)
  return sys(on, async (tx) => {
    const [taken] = await tx.select({ id: users.id }).from(users).where(sql`lower(${users.email}) = ${v.email}`)
    if (taken) throw new Error('This e-mail already has a login: use another one for the partner')
    const password = newPassword()
    const [u] = await tx.insert(users).values({ name: v.contactPerson, email: v.email, phone: formatPhone(v.phone), branchId: null, passwordHash: await hashPassword(password), mustChangePassword: true }).returning({ id: users.id })
    await tx.insert(userRoles).values({ userId: u.id, role: 'b2b_partner' })
    const [p] = await tx.insert(b2bPartners).values({ ...v, phone: formatPhone(v.phone), commissionPct: v.commissionPct == null ? null : String(v.commissionPct), userId: u.id, createdBy: actor.userId }).returning({ id: b2bPartners.id })
    await audit(tx, actor, { action: 'create', entity: 'b2b_partner', entityId: p.id, after: { businessName: v.businessName, email: v.email, commissionPct: v.commissionPct } })
    return { id: p.id, email: v.email, password }
  })
}

export async function updatePartner(actor: Actor, id: string, raw: PartnerInput & { isActive?: boolean }, on?: Tx) {
  assertCan(actor, 'update', 'b2b')
  const v = partnerInput.parse(raw)
  return sys(on, async (tx) => {
    const [p] = await tx.select().from(b2bPartners).where(eq(b2bPartners.id, uuid.parse(id)))
    if (!p) throw new Error('Partner not found')
    if (p.userId && v.email !== p.email.toLowerCase()) {
      const [taken] = await tx.select({ id: users.id }).from(users).where(and(sql`lower(${users.email}) = ${v.email}`, sql`${users.id} <> ${p.userId}`, sql`${users.deletedAt} IS NULL`))
      if (taken) throw new Error('This e-mail already has a login')
    }
    const active = raw.isActive ?? p.isActive
    await tx.update(b2bPartners).set({ ...v, phone: formatPhone(v.phone), commissionPct: v.commissionPct == null ? null : String(v.commissionPct), isActive: active }).where(eq(b2bPartners.id, p.id))
    if (p.userId) await tx.update(users).set({ name: v.contactPerson, email: v.email, phone: formatPhone(v.phone), isActive: active }).where(eq(users.id, p.userId))
    await audit(tx, actor, { action: 'update', entity: 'b2b_partner', entityId: p.id, before: { commissionPct: p.commissionPct, isActive: p.isActive }, after: { commissionPct: v.commissionPct, isActive: active } })
  })
}

/** A new password for the partner's login (shown once); they choose their own at the next sign-in. */
export async function resetPartnerPassword(actor: Actor, id: string, on?: Tx) {
  assertCan(actor, 'update', 'b2b')
  return sys(on, async (tx) => {
    const [p] = await tx.select().from(b2bPartners).where(eq(b2bPartners.id, uuid.parse(id)))
    if (!p?.userId) throw new Error('Partner not found')
    const password = newPassword()
    await tx.update(users).set({ passwordHash: await hashPassword(password), mustChangePassword: true, passwordChangedAt: new Date() }).where(eq(users.id, p.userId))
    await audit(tx, actor, { action: 'reset_password', entity: 'b2b_partner', entityId: p.id })
    return { email: p.email, password }
  })
}

// ---- figures ----------------------------------------------------------------------------------------------------------
export type PartnerFigures = {
  leads: number; waiting: number; inFollowUp: number; registered: number; lost: number
  /** fees agreed by their registered students (after discounts), collected so far (real payments), still owed */
  fees: number; collected: number; pending: number
  /** commission: earned on what was collected, expected on what is still owed, paid out, and due now (earned - paid) */
  earned: number; expected: number; paidOut: number; due: number
}

/** Each partner's figures (all partners, or one). */
export async function partnerFigures(tx: Tx, partnerId?: string): Promise<Map<string, PartnerFigures>> {
  const rows = (await tx.execute<Record<string, string>>(sql`
    with s as (
      select e.b2b_partner_id as pid, r.id, e.b2b_pct as pct, b.charged - b.discounted as fee,
        case when r.status = 'discontinued' then 0 else b.balance end as balance, -- a discontinued student's fees are dead, not pending
        coalesce((select sum(p.amount) from v_live_payments p where p.registration_id = r.id), 0) as paid
      from registrations r join enquiries e on e.id = r.enquiry_id join v_fee_balance b on b.registration_id = r.id
      where e.b2b_partner_id is not null and r.deleted_at is null and (${partnerId ?? null}::uuid is null or e.b2b_partner_id = ${partnerId ?? null}::uuid)
    )
    select pa.id,
      (select count(*) from b2b_leads l where l.partner_id = pa.id) as leads,
      (select count(*) from b2b_leads l where l.partner_id = pa.id and l.enquiry_id is null and l.rejected_reason is null) as waiting,
      (select count(*) from b2b_leads l join enquiries e on e.id = l.enquiry_id where l.partner_id = pa.id and e.b2b_partner_id = pa.id and e.status not in ('joined', 'not_joined', 'dead')) as in_follow_up,
      (select count(*) from b2b_leads l join enquiries e on e.id = l.enquiry_id where l.partner_id = pa.id and (e.status in ('not_joined', 'dead'))) + (select count(*) from b2b_leads l where l.partner_id = pa.id and l.rejected_reason is not null) as lost,
      (select count(*) from s where s.pid = pa.id) as registered,
      (select coalesce(sum(fee), 0) from s where s.pid = pa.id) as fees,
      (select coalesce(sum(paid), 0) from s where s.pid = pa.id) as collected,
      (select coalesce(sum(greatest(balance, 0)), 0) from s where s.pid = pa.id) as pending,
      (select coalesce(sum(round(paid * pct / 100)), 0) from s where s.pid = pa.id) as earned,
      (select coalesce(sum(round(greatest(balance, 0) * pct / 100)), 0) from s where s.pid = pa.id) as expected,
      (select coalesce(sum(amount), 0) from b2b_payouts o where o.partner_id = pa.id) as paid_out
    from b2b_partners pa where (${partnerId ?? null}::uuid is null or pa.id = ${partnerId ?? null}::uuid)`)).rows
  return new Map(rows.map((r) => [r.id, {
    leads: n(r.leads), waiting: n(r.waiting), inFollowUp: n(r.in_follow_up), registered: n(r.registered), lost: n(r.lost),
    fees: n(r.fees), collected: n(r.collected), pending: n(r.pending), earned: n(r.earned), expected: n(r.expected), paidOut: n(r.paid_out), due: n(r.earned) - n(r.paid_out),
  }]))
}

const NO_FIGURES: PartnerFigures = { leads: 0, waiting: 0, inFollowUp: 0, registered: 0, lost: 0, fees: 0, collected: 0, pending: 0, earned: 0, expected: 0, paidOut: 0, due: 0 }
export type PartnerRow = { id: string; businessName: string; contactPerson: string; phone: string; email: string; address: string | null; city: string | null; state: string | null; gstNo: string | null; notes: string | null
  commissionPct: number | null; isActive: boolean; createdAt: string; lastLoginAt: string | null; figures: PartnerFigures
  /** the code in their links /refer/<code>; their fee sheet (name, uploaded when), if one is given */
  refCode: string; feeSheet: { name: string; mime: string; at: string } | null }

export async function listPartners(tx: Tx, actor: Actor, on?: Tx): Promise<PartnerRow[]> {
  assertCan(actor, 'read', 'b2b')
  const rows = (await tx.execute<Record<string, never>>(sql`select p.*, u.last_login_at from b2b_partners p left join users u on u.id = p.user_id order by p.is_active desc, lower(p.business_name)`)).rows
  // every branch's students count, whoever looks: on the system connection
  const figs = await sys(on, (t) => partnerFigures(t))
  const sheets = new Map((await sys(on, (t) => t.select({ id: b2bFeeSheets.partnerId, name: b2bFeeSheets.fileName, mime: b2bFeeSheets.mime, at: b2bFeeSheets.uploadedAt }).from(b2bFeeSheets)))
    .map((x) => [x.id, { name: x.name, mime: x.mime, at: x.at.toISOString() }]))
  return rows.map((r) => ({
    id: r.id, businessName: r.business_name, contactPerson: r.contact_person, phone: r.phone, email: r.email, address: r.address, city: r.city, state: r.state, gstNo: r.gst_no, notes: r.notes,
    commissionPct: r.commission_pct == null ? null : Number(r.commission_pct), isActive: r.is_active, createdAt: new Date(r.created_at).toISOString(),
    lastLoginAt: r.last_login_at ? new Date(r.last_login_at).toISOString() : null, figures: figs.get(r.id) ?? NO_FIGURES,
    refCode: r.ref_code, feeSheet: sheets.get(r.id) ?? null,
  }))
}

// ---- leads ----------------------------------------------------------------------------------------------------------
const leadInput = z.object({
  name: z.string().trim().min(2, 'Write the name').max(120),
  phone: z.string().trim().refine(isValidPhone, PHONE_ERROR),
  email: z.preprocess((v) => (v == null || v === '' ? null : String(v).trim().toLowerCase()), z.string().email('Enter a valid e-mail').nullable()).optional(),
  course: opt(150), qualification: opt(150), location: opt(150), remarks: opt(1000),
})
export type B2bLeadInput = z.input<typeof leadInput>

/** A lead the partner sends (form or upload): kept in the B2B inbox with today's commission %. 'skipped': sent before. */
export async function addPartnerLead(tx: Tx, partner: { id: string; commissionPct: string | null }, raw: B2bLeadInput, via: 'portal' | 'upload' | 'link' = 'portal'): Promise<'created' | 'skipped'> {
  const v = leadInput.parse(raw)
  const phoneNorm = normalizePhone(v.phone)
  const [dup] = await tx.select({ id: b2bLeads.id }).from(b2bLeads).where(and(eq(b2bLeads.partnerId, partner.id), eq(b2bLeads.phoneNorm, phoneNorm)))
  if (dup) return 'skipped'
  await tx.insert(b2bLeads).values({ partnerId: partner.id, ...v, phone: phoneNorm, phoneNorm, commissionPct: String(await pctOf(partner)), via })
  return 'created'
}

export type B2bLeadRow = {
  id: string; partnerId: string; partner: string; name: string; phone: string; email: string | null; course: string | null; qualification: string | null; location: string | null; remarks: string | null
  pct: number; createdAt: string; branch: string | null; enquiryId: string | null; enquiryNo: string | null; status: string | null; nextFollowUp: string | null; rejected: string | null
  regNo: string | null; placedAt: string | null
  /** lead: sent as a lead; registration: the student filled in the whole registration form (details) */
  kind: 'lead' | 'registration'; via: string; details: RegisterDetails | null
}
const leadRows = (rows: Record<string, never>[]): B2bLeadRow[] => rows.map((r) => ({
  id: r.id, partnerId: r.partner_id, partner: r.partner, name: r.name, phone: r.phone, email: r.email, course: r.course, qualification: r.qualification, location: r.location, remarks: r.remarks,
  pct: Number(r.commission_pct), createdAt: new Date(r.created_at).toISOString(), branch: r.branch, enquiryId: r.enquiry_id, enquiryNo: r.enquiry_no, status: r.status,
  nextFollowUp: r.next_follow_up, rejected: r.rejected_reason, regNo: r.reg_no, placedAt: r.placed_at ? new Date(r.placed_at).toISOString() : null,
  kind: r.kind === 'registration' ? 'registration' : 'lead', via: r.via ?? 'portal', details: (r.details as RegisterDetails | null) ?? null,
}))
const LEADS_SQL = (where: ReturnType<typeof sql>) => sql`
  select l.*, p.business_name as partner, br.name as branch, e.enquiry_no, e.status::text as status, e.next_follow_up::text as next_follow_up,
    (select r.reg_no from registrations r where r.enquiry_id = e.id and r.deleted_at is null order by r.created_at desc limit 1) as reg_no
  from b2b_leads l join b2b_partners p on p.id = l.partner_id left join branches br on br.id = l.branch_id left join enquiries e on e.id = l.enquiry_id
  where ${where} order by (l.enquiry_id is null and l.rejected_reason is null) desc, l.created_at desc limit 1000`

/** The B2B inbox and every partner lead (staff). state: waiting (no branch yet) | placed | turned down | all. */
export async function listB2bLeads(tx: Tx, actor: Actor, q: { state?: string; partnerId?: string | null; q?: string | null } = {}, on?: Tx): Promise<B2bLeadRow[]> {
  assertCan(actor, 'read', 'b2b')
  const partnerId = q.partnerId && uuid.safeParse(q.partnerId).success ? q.partnerId : null
  const like = q.q?.trim() ? `%${q.q.trim().replace(/[%_\\]/g, (c) => `\\${c}`)}%` : null
  const st = q.state ?? 'all'
  // read on the system connection: a lead placed in a branch is followed there (the B2B manager may not be of that branch)
  // the system connection: a lead placed in a branch is followed there (the B2B manager may not be of that branch)
  return sys(on, async (s) => leadRows((await s.execute<Record<string, never>>(LEADS_SQL(sql`
    (${partnerId}::uuid is null or l.partner_id = ${partnerId}::uuid)
    and (${like}::text is null or l.name ilike ${like} or l.phone like ${like} or p.business_name ilike ${like})
    and (${st} = 'all' or (${st} = 'waiting' and l.enquiry_id is null and l.rejected_reason is null) or (${st} = 'placed' and l.enquiry_id is not null) or (${st} = 'rejected' and l.rejected_reason is not null))`))).rows))
}

/**
 * Sends a partner's lead to a branch: it becomes a lead there (source B2B, the partner and their % on it) and is followed
 * up as any lead. Someone already a lead in that branch stays theirs: the partner lead is linked to it but earns nothing.
 */
export async function placeB2bLead(actor: Actor, rawId: string, rawBranch: string, on?: Tx) {
  assertCan(actor, 'assign', 'b2b')
  const id = uuid.parse(rawId), branchId = uuid.parse(rawBranch)
  return sys(on, async (tx) => {
    const [l] = await tx.select().from(b2bLeads).where(eq(b2bLeads.id, id)).for('update')
    if (!l) throw new Error('Lead not found')
    if (l.enquiryId) throw new Error('This lead was already sent to a branch')
    const [partner] = await tx.select().from(b2bPartners).where(eq(b2bPartners.id, l.partnerId))
    const [branch] = await tx.select().from(branches).where(and(eq(branches.id, branchId), eq(branches.isActive, true)))
    if (!branch) throw new Error('Choose an active branch')
    const d = l.kind === 'registration' ? (l.details as RegisterDetails | null) : null
    const [first, ...rest] = l.name.trim().split(/\s+/)
    const { person } = await upsertPerson(tx, branchId, d
      ? { firstName: d.firstName.slice(0, 100), lastName: d.lastName?.slice(0, 100) || null, phone: l.phone, email: l.email, altPhone: d.altPhone }
      : { firstName: first.slice(0, 100), lastName: rest.join(' ').slice(0, 100) || null, phone: l.phone, email: l.email })
    if (d) await fillPerson(tx, branchId, person, d)
    const [open] = await tx.select({ id: enquiries.id, enquiryNo: enquiries.enquiryNo, partner: enquiries.b2bPartnerId, createdAt: enquiries.createdAt }).from(enquiries)
      .where(and(eq(enquiries.branchId, branchId), eq(enquiries.personId, person.id), sql`${enquiries.status} not in ('joined', 'not_joined', 'dead')`)).limit(1)
    const note = [`B2B partner: ${partner.businessName} (${partner.contactPerson}, ${partner.phone})`,
      d && 'Filled in the whole registration form with the partner’s link: Register opens with their details filled in.', l.course && `Course: ${l.course}`, l.qualification && `Qualification: ${l.qualification}`, l.remarks && `Partner's remarks: ${l.remarks}`].filter(Boolean).join('\n')
    if (open) {
      const already = open.partner && open.partner !== l.partnerId ? 'another partner' : open.partner ? 'this partner' : 'the branch itself'
      await tx.update(b2bLeads).set({ branchId, enquiryId: open.id, placedBy: actor.userId, placedAt: new Date(), rejectedReason: open.partner === l.partnerId ? null : `Already a lead of ${branch.name} (${open.enquiryNo}, from ${already}) before this partner sent it: no commission` }).where(eq(b2bLeads.id, l.id))
      await tx.insert(enquiryEvents).values({ enquiryId: open.id, branchId, byUser: actor.userId, fromStatus: null, toStatus: 'new', note: `Also sent by a B2B partner.\n${note}` })
      await audit(tx, actor, { action: 'b2b_place_existing', entity: 'b2b_lead', entityId: l.id, after: { enquiryId: open.id } })
      return { enquiryNo: open.enquiryNo, existing: true }
    }
    const [source] = await tx.select({ id: lookups.id }).from(lookups).where(and(eq(lookups.kind, 'enquiry_source'), eq(lookups.value, 'B2B')))
    const [course] = l.course ? await tx.select({ id: courses.id, departmentId: courses.departmentId }).from(courses).where(and(sql`lower(${courses.title}) = lower(${l.course.trim()})`, eq(courses.isActive, true))).limit(1) : []
    const enquiryNo = await nextEnquiryNo(tx, branchId, branch.code)
    const [enq] = await tx.insert(enquiries).values({
      enquiryNo, branchId, personId: person.id, sourceId: source?.id ?? null, courseId: course?.id ?? null, departmentId: course?.departmentId ?? null,
      location: l.location?.slice(0, 200) || null, visited: false, createdBy: actor.userId, b2bPartnerId: l.partnerId, b2bPct: l.commissionPct,
    }).returning({ id: enquiries.id })
    await tx.insert(enquiryEvents).values({ enquiryId: enq.id, branchId, byUser: actor.userId, fromStatus: null, toStatus: 'new', note })
    await tx.update(b2bLeads).set({ branchId, enquiryId: enq.id, placedBy: actor.userId, placedAt: new Date(), rejectedReason: null }).where(eq(b2bLeads.id, l.id))
    await audit(tx, actor, { action: 'b2b_place', entity: 'b2b_lead', entityId: l.id, after: { enquiryId: enq.id, branchId, partnerId: l.partnerId } })
    return { enquiryNo, existing: false }
  })
}

/** Turns a lead in the inbox down (spam, duplicate, out of area…), with the reason the partner sees. */
export async function rejectB2bLead(actor: Actor, rawId: string, reason: string, on?: Tx) {
  assertCan(actor, 'assign', 'b2b')
  const why = z.string().trim().min(3, 'Write why (the partner sees it)').max(300).parse(reason)
  await sys(on, async (tx) => {
    const [l] = await tx.update(b2bLeads).set({ rejectedReason: why, placedBy: actor.userId, placedAt: new Date() }).where(and(eq(b2bLeads.id, uuid.parse(rawId)), sql`enquiry_id is null`)).returning({ id: b2bLeads.id })
    if (!l) throw new Error('Lead not found, or already sent to a branch')
    await audit(tx, actor, { action: 'b2b_reject', entity: 'b2b_lead', entityId: l.id, after: { reason: why } })
  })
}

// ---- students, payouts, history (staff and the partner portal) -------------------------------------------------------
export type PartnerStudent = { registrationId: string; regNo: string; name: string; course: string; branch: string; enrolled: string; status: string; pct: number
  fee: number; paid: number; pending: number; earned: number; expected: number }

/** A partner's registered students with their fees and the commission on them. */
export async function partnerStudents(tx: Tx, partnerId: string): Promise<PartnerStudent[]> {
  const rows = (await tx.execute<Record<string, never>>(sql`
    select r.id, r.reg_no, trim(pe.first_name || ' ' || coalesce(pe.last_name, '')) as name, coalesce(c.title, r.custom_course_title, d.name, '') as course, br.name as branch,
      r.enrollment_date::text as enrolled, r.status::text as status, e.b2b_pct as pct, b.charged - b.discounted as fee, greatest(b.balance, 0) as pending,
      coalesce((select sum(p.amount) from v_live_payments p where p.registration_id = r.id), 0) as paid
    from registrations r join enquiries e on e.id = r.enquiry_id join persons pe on pe.id = r.person_id join branches br on br.id = r.branch_id join v_fee_balance b on b.registration_id = r.id
      left join courses c on c.id = r.course_id left join departments d on d.id = r.department_id
    where e.b2b_partner_id = ${partnerId} and r.deleted_at is null order by r.enrollment_date desc`)).rows
  return rows.map((r) => {
    const pct = Number(r.pct), paid = n(r.paid), pending = n(r.pending)
    return { registrationId: r.id, regNo: r.reg_no, name: r.name, course: r.course, branch: r.branch, enrolled: r.enrolled, status: r.status, pct, fee: n(r.fee), paid, pending, earned: Math.round((paid * pct) / 100), expected: Math.round((pending * pct) / 100) }
  })
}

/** Commission earned month by month (by the month each payment was received). */
export async function partnerMonths(tx: Tx, partnerId: string): Promise<{ month: string; collected: number; earned: number; paidOut: number }[]> {
  const rows = (await tx.execute<{ m: string; collected: string; earned: string; paid_out: string }>(sql`
    with pay as (
      select to_char((p.paid_at at time zone 'Asia/Kolkata')::date, 'YYYY-MM') as m, sum(p.amount) as collected, sum(round(p.amount * e.b2b_pct / 100)) as earned
      from v_live_payments p join registrations r on r.id = p.registration_id join enquiries e on e.id = r.enquiry_id
      where e.b2b_partner_id = ${partnerId} group by 1),
    out as (select for_month as m, sum(amount) as paid_out from b2b_payouts where partner_id = ${partnerId} group by 1)
    select coalesce(pay.m, out.m) as m, coalesce(pay.collected, 0) as collected, coalesce(pay.earned, 0) as earned, coalesce(out.paid_out, 0) as paid_out
    from pay full join out on out.m = pay.m order by 1 desc limit 36`)).rows
  return rows.map((r) => ({ month: r.m, collected: n(r.collected), earned: n(r.earned), paidOut: n(r.paid_out) }))
}

export type PayoutRow = { id: string; amount: number; forMonth: string; paidOn: string; mode: string | null; txnRef: string | null; note: string | null; proofName: string | null; by: string | null; createdAt: string }
export async function partnerPayouts(tx: Tx, partnerId: string): Promise<PayoutRow[]> {
  const rows = (await tx.execute<Record<string, never>>(sql`select o.id, o.amount, o.for_month, o.paid_on::text as paid_on, o.mode, o.txn_ref, o.note, o.proof_name, u.name as by, o.created_at
    from b2b_payouts o left join users u on u.id = o.created_by where o.partner_id = ${partnerId} order by o.paid_on desc, o.created_at desc`)).rows
  return rows.map((r) => ({ id: r.id, amount: n(r.amount), forMonth: r.for_month, paidOn: r.paid_on, mode: r.mode, txnRef: r.txn_ref, note: r.note, proofName: r.proof_name, by: r.by, createdAt: new Date(r.created_at).toISOString() }))
}

/** One partner's full picture for staff (students, months, payouts). */
export async function partnerDetail(actor: Actor, partnerId: string, on?: Tx) {
  assertCan(actor, 'read', 'b2b')
  const id = uuid.parse(partnerId)
  return sys(on, async (tx) => ({ students: await partnerStudents(tx, id), months: await partnerMonths(tx, id), payouts: await partnerPayouts(tx, id), figures: (await partnerFigures(tx, id)).get(id)! }))
}

const payoutInput = z.object({
  partnerId: z.string().uuid(),
  amount: z.coerce.number().positive('Enter the amount paid').max(1e8),
  forMonth: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Choose the month it is for'),
  paidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose the day it was paid'),
  mode: opt(40), txnRef: opt(100), note: opt(500),
})
export type PayoutInput = z.input<typeof payoutInput>

/** Records a payout to a partner, with its proof (bill / bank slip / screenshot); the amount due goes down by it. */
export async function recordPayout(actor: Actor, raw: PayoutInput, proof: { fileName: string; mime: string; bytes: Buffer } | null, on?: Tx) {
  assertCan(actor, 'payout', 'b2b')
  const v = payoutInput.parse(raw)
  return sys(on, async (tx) => {
    const [p] = await tx.select({ id: b2bPartners.id }).from(b2bPartners).where(eq(b2bPartners.id, v.partnerId))
    if (!p) throw new Error('Partner not found')
    const amount = Math.round(v.amount * 100)
    const [row] = (await tx.execute<{ id: string }>(sql`insert into b2b_payouts (partner_id, amount, for_month, paid_on, mode, txn_ref, note, proof_name, proof_mime, proof_size, proof, created_by)
      values (${p.id}, ${amount}, ${v.forMonth}, ${v.paidOn}::date, ${v.mode ?? null}, ${v.txnRef ?? null}, ${v.note ?? null}, ${proof?.fileName ?? null}, ${proof?.mime ?? null}, ${proof?.bytes.length ?? null}, ${proof?.bytes ?? null}, ${actor.userId}) returning id`)).rows
    await audit(tx, actor, { action: 'b2b_payout', entity: 'b2b_partner', entityId: p.id, after: { payoutId: row.id, amount, forMonth: v.forMonth, proof: !!proof } })
    return row
  })
}

/** Every payout to every partner (newest first), for the download. */
export async function allPayouts(tx: Tx, actor: Actor) {
  assertCan(actor, 'read', 'b2b')
  return (await tx.execute<Record<string, never>>(sql`select o.paid_on::text as paid_on, o.for_month, p.business_name as partner, o.amount, o.mode, o.txn_ref, o.note, o.proof_name, u.name as by, o.created_at
    from b2b_payouts o join b2b_partners p on p.id = o.partner_id left join users u on u.id = o.created_by order by o.paid_on desc, o.created_at desc`)).rows
}

/** A payout's proof file: staff with the B2B tick, or the partner it was paid to. */
export async function payoutProof(viewer: { actor: Actor; partnerId: string | null }, id: string, on?: Tx) {
  if (!uuid.safeParse(id).success) return null
  return sys(on, async (tx) => {
    const [r] = (await tx.execute<{ partner_id: string; proof_name: string | null; proof_mime: string | null; proof: Buffer | null }>(sql`select partner_id, proof_name, proof_mime, proof from b2b_payouts where id = ${id}`)).rows
    if (!r?.proof) return null
    const staff = viewer.actor.role !== 'b2b_partner' && (viewer.actor.perms ?? []).includes('b2b:read') || viewer.actor.role === 'super_admin'
    if (!staff && viewer.partnerId !== r.partner_id) return null
    return { name: r.proof_name ?? 'proof', mime: r.proof_mime ?? 'application/octet-stream', data: r.proof }
  })
}

/** The lead's history the partner may see: status changes and follow-up calls with their dates. */
export async function leadTimeline(tx: Tx, enquiryId: string) {
  return (await tx.execute<{ at: string; to_status: string | null; follow_up_date: string | null; note: string | null }>(sql`
    select at, to_status::text, follow_up_date::text, note from enquiry_events where enquiry_id = ${enquiryId} order by at desc limit 50`)).rows
    .map((r) => ({ at: new Date(r.at).toISOString(), status: r.to_status, nextFollowUp: r.follow_up_date, note: r.note }))
}

// ---- the partner portal (the signed-in partner's own rows only) -------------------------------------------------------
export async function partnerOf(userId: string, on?: Tx) {
  const [p] = await sys(on, (tx) => tx.select().from(b2bPartners).where(and(eq(b2bPartners.userId, userId), eq(b2bPartners.isActive, true))))
  return p ?? null
}

export async function partnerPortal(userId: string, on?: Tx) {
  const p = await partnerOf(userId, on)
  if (!p) return null
  return sys(on, async (tx) => ({
    partner: { id: p.id, businessName: p.businessName, contactPerson: p.contactPerson, email: p.email, phone: p.phone, city: p.city, pct: await pctOf(p), refCode: p.refCode },
    feeSheet: await feeSheetOf(tx, p.id),
    figures: (await partnerFigures(tx, p.id)).get(p.id)!,
    leads: leadRows((await tx.execute<Record<string, never>>(LEADS_SQL(sql`l.partner_id = ${p.id}`))).rows),
    students: await partnerStudents(tx, p.id),
    months: await partnerMonths(tx, p.id),
    payouts: await partnerPayouts(tx, p.id),
  }))
}

/** The partner's own lead's history (only for a lead of theirs). */
export async function partnerLeadTimeline(userId: string, leadId: string, on?: Tx) {
  const p = await partnerOf(userId, on)
  if (!p || !uuid.safeParse(leadId).success) return []
  return sys(on, async (tx) => {
    const [l] = await tx.select({ enquiryId: b2bLeads.enquiryId }).from(b2bLeads).where(and(eq(b2bLeads.id, leadId), eq(b2bLeads.partnerId, p.id)))
    return l?.enquiryId ? leadTimeline(tx, l.enquiryId) : []
  })
}

// ---- the partner's own links: a lead form and a registration form, with QR codes ---------------------------------------
// /refer/<code> and /refer/<code>/register are public (no sign-in). What is sent there arrives in the B2B inbox under the
// partner with their % of that day, as a lead they sent themselves; once sent to a branch it is followed up there, and
// the student counts for the partner when they register (also straight from the registration form).

/** The partner's two public links. */
export const referLinks = (origin: string, code: string) => ({ lead: `${origin}/refer/${code}`, register: `${origin}/refer/${code}/register` })

const CODE = /^[a-z0-9]{6,32}$/
/** The active partner whose link this is (public pages). */
async function partnerByCode(tx: Tx, code: string) {
  if (!CODE.test(code)) return null
  const [p] = await tx.select().from(b2bPartners).where(and(eq(b2bPartners.refCode, code), eq(b2bPartners.isActive, true)))
  return p ?? null
}

export type ReferForm = { ok: true; partner: string; courses: string[]; occupationTypes: { id: string; value: string }[] } | { ok: false; why: string }

/** Opening a partner's link: who it is from, the courses and the occupation types for the form. */
export async function openReferForm(code: string, on?: Tx): Promise<ReferForm> {
  return sys(on, async (tx) => {
    const p = await partnerByCode(tx, code)
    if (!p) return { ok: false, why: 'This link is not valid any more. Please ask for a new one.' }
    const courseRows = (await tx.execute<{ title: string }>(sql`select distinct title from courses where is_active order by title limit 400`)).rows
    const occupationTypes = (await tx.execute<{ id: string; value: string }>(sql`select id, value from lookups where kind = 'occupation_type' and is_active order by sort_order, value`)).rows
    return { ok: true, partner: p.businessName, courses: courseRows.map((c) => c.title), occupationTypes }
  })
}

/** Someone sends the lead form of a partner's link. 'skipped': this number already reached the partner's leads. */
export async function sendReferLead(code: string, raw: B2bLeadInput, on?: Tx): Promise<'created' | 'skipped'> {
  return sys(on, async (tx) => {
    const p = await partnerByCode(tx, code)
    if (!p) throw new Error('This link is not valid any more. Please ask for a new one.')
    return addPartnerLead(tx, p, raw, 'link')
  })
}

/** The registration form of a partner's link: the student's own details (as a registration link) and the course and where. */
export const registerInput = linkDetailsInput.extend({
  course: z.preprocess((v) => (typeof v === 'string' ? v.trim() : ''), z.string().min(1, 'Choose the course you want to join').max(150)),
  location: z.preprocess((v) => (typeof v === 'string' && v.trim() ? v.trim() : null), z.string().max(150).nullable()),
})
export type RegisterDetails = z.output<typeof registerInput>

/** Someone sends the registration form of a partner's link: a 'registration' lead in the B2B inbox with all the details. */
export async function sendReferRegistration(code: string, raw: unknown, on?: Tx) {
  const d = registerInput.parse(raw)
  return sys(on, async (tx) => {
    const p = await partnerByCode(tx, code)
    if (!p) throw new Error('This link is not valid any more. Please ask for a new one.')
    const phoneNorm = normalizePhone(d.phone)
    const [dup] = await tx.select({ id: b2bLeads.id, kind: b2bLeads.kind, enquiryId: b2bLeads.enquiryId }).from(b2bLeads).where(and(eq(b2bLeads.partnerId, p.id), eq(b2bLeads.phoneNorm, phoneNorm)))
    const row = {
      name: `${d.firstName} ${d.lastName ?? ''}`.trim().slice(0, 120), email: d.email.toLowerCase(), course: d.course, qualification: d.qualification.slice(0, 150), location: d.location,
      kind: 'registration', details: d, via: 'link',
    }
    if (dup) {
      // sent as a lead before and still waiting: the registration form completes it; one already with a branch stays as it is
      if (dup.enquiryId || dup.kind === 'registration') throw new Error('Your details were already sent. Thank you! The institute will contact you.')
      await tx.update(b2bLeads).set(row).where(eq(b2bLeads.id, dup.id))
      return
    }
    await tx.insert(b2bLeads).values({ partnerId: p.id, ...row, phone: phoneNorm, phoneNorm, commissionPct: String(await pctOf(p)) })
  })
}

/** A registration form's details go onto the student in the branch (only what is empty there), so Register opens filled in. */
async function fillPerson(tx: Tx, branchId: string, person: typeof persons.$inferSelect, d: RegisterDetails | LinkDetails) {
  const want: Partial<typeof persons.$inferInsert> = {
    dob: d.dob, gender: d.gender, fatherName: d.fatherName, motherName: d.motherName, guardianPhone: d.guardianPhone, address: d.address, altPhone: d.altPhone ?? null,
    ...(d.aadhaarNo && !person.aadhaarNo ? aadhaarColumns(d.aadhaarNo) : {}),
  }
  const patch = Object.fromEntries(Object.entries(want).filter(([k, v]) => v != null && v !== '' && (person as Record<string, unknown>)[k] == null))
  if (Object.keys(patch).length) await tx.update(persons).set(patch).where(eq(persons.id, person.id))
  const [occ] = await tx.select({ id: personOccupations.id }).from(personOccupations).where(eq(personOccupations.personId, person.id)).limit(1)
  if (!occ && d.occupationTypeId) await tx.insert(personOccupations).values({ personId: person.id, branchId, typeId: d.occupationTypeId, qualification: d.qualification, schoolOrCollege: d.schoolOrCollege })
}

// ---- fee sheets: the fee structure given to one partner (PDF or Word) -------------------------------------------------
export const FEE_SHEET_MAX = 10 * 1024 * 1024
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
export type FeeSheet = { name: string; mime: string; at: string; blocks: DocBlock[] | null }

/** Gives a partner their fee sheet (replacing the one before): a PDF, or a Word file whose tables the portal shows. */
export async function saveFeeSheet(actor: Actor, rawPartner: string, file: { name: string; bytes: Buffer }, on?: Tx) {
  assertCan(actor, 'update', 'b2b')
  const partnerId = uuid.parse(rawPartner)
  if (!file.bytes.length) throw new Error('Choose the PDF or Word file')
  if (file.bytes.length > FEE_SHEET_MAX) throw new Error('The file must be 10 MB or smaller')
  const head = file.bytes.subarray(0, 5).toString('latin1')
  let mime: string, blocks: DocBlock[] | null = null
  if (head === '%PDF-') mime = 'application/pdf'
  else if (head.startsWith('PK') && /\.docx$/i.test(file.name)) {
    mime = DOCX
    blocks = readDocx(file.bytes)
    if (!blocks.length) throw new Error('This Word file has no text or tables')
  } else throw new Error('Upload a PDF (.pdf) or a Word file (.docx). For an old .doc file, save it as .docx first.')
  const name = file.name.replace(/[\\/\r\n"]/g, '_').slice(-150) || (mime === DOCX ? 'fees.docx' : 'fees.pdf')
  return sys(on, async (tx) => {
    const [p] = await tx.select({ id: b2bPartners.id }).from(b2bPartners).where(eq(b2bPartners.id, partnerId))
    if (!p) throw new Error('Partner not found')
    const values = { fileName: name, mime, size: file.bytes.length, data: file.bytes, blocks, uploadedBy: actor.userId, uploadedAt: new Date() }
    await tx.insert(b2bFeeSheets).values({ partnerId, ...values }).onConflictDoUpdate({ target: b2bFeeSheets.partnerId, set: values })
    await audit(tx, actor, { action: 'b2b_fee_sheet', entity: 'b2b_partner', entityId: partnerId, after: { file: name, mime, size: file.bytes.length } })
    return { name, mime }
  })
}

export async function removeFeeSheet(actor: Actor, rawPartner: string, on?: Tx) {
  assertCan(actor, 'update', 'b2b')
  const partnerId = uuid.parse(rawPartner)
  await sys(on, async (tx) => {
    const [gone] = await tx.delete(b2bFeeSheets).where(eq(b2bFeeSheets.partnerId, partnerId)).returning({ name: b2bFeeSheets.fileName })
    if (!gone) throw new Error('This partner has no fee sheet')
    await audit(tx, actor, { action: 'b2b_fee_sheet_remove', entity: 'b2b_partner', entityId: partnerId, before: { file: gone.name } })
  })
}

/** A partner's fee sheet without the file itself (what the portal and the B2B page show). */
export async function feeSheetOf(tx: Tx, partnerId: string): Promise<FeeSheet | null> {
  const [f] = await tx.select({ name: b2bFeeSheets.fileName, mime: b2bFeeSheets.mime, at: b2bFeeSheets.uploadedAt, blocks: b2bFeeSheets.blocks }).from(b2bFeeSheets).where(eq(b2bFeeSheets.partnerId, partnerId))
  return f ? { name: f.name, mime: f.mime, at: f.at.toISOString(), blocks: (f.blocks as DocBlock[] | null) ?? null } : null
}

/** For staff: one partner's fee sheet (the B2B page opens it to show it). */
export async function partnerFeeSheet(actor: Actor, rawPartner: string, on?: Tx) {
  assertCan(actor, 'read', 'b2b')
  return sys(on, (tx) => feeSheetOf(tx, uuid.parse(rawPartner)))
}

/** The fee sheet's file: staff with the B2B tick, or the partner it belongs to. */
export async function feeSheetFile(viewer: { actor: Actor; partnerId: string | null }, rawPartner: string, on?: Tx) {
  if (!uuid.safeParse(rawPartner).success) return null
  const staff = viewer.actor.role === 'super_admin' || (viewer.actor.role !== 'b2b_partner' && (viewer.actor.perms ?? []).includes('b2b:read'))
  if (!staff && viewer.partnerId !== rawPartner) return null
  return sys(on, async (tx) => {
    const [f] = await tx.select({ name: b2bFeeSheets.fileName, mime: b2bFeeSheets.mime, data: b2bFeeSheets.data }).from(b2bFeeSheets).where(eq(b2bFeeSheets.partnerId, rawPartner))
    return f ?? null
  })
}

/** Who may get a partner's QR codes: staff with the B2B tick (any partner), or the partner (their own). The code, or null. */
export async function refCodeFor(viewer: { actor: Actor; partnerId: string | null }, rawPartner: string | null, on?: Tx) {
  const staff = viewer.actor.role === 'super_admin' || (viewer.actor.role !== 'b2b_partner' && (viewer.actor.perms ?? []).includes('b2b:read'))
  const id = staff ? rawPartner : viewer.partnerId
  if (!id || !uuid.safeParse(id).success) return null
  return sys(on, async (tx) => {
    const [p] = await tx.select({ code: b2bPartners.refCode, name: b2bPartners.businessName }).from(b2bPartners).where(eq(b2bPartners.id, id))
    return p ?? null
  })
}
