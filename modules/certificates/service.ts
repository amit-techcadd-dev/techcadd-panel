// Certificate workflow. Eligibility is NOT stored: it is read from v_certificate_eligibility every time (P6).
import { and, eq, sql } from 'drizzle-orm'
import { audit } from '@/lib/audit'
import { assertCan } from '@/lib/auth/permissions'
import { certHash, hashMatches } from '@/lib/certificate-hash'
import { branches, certificateRequests, certificates, courses, departments, persons, registrations } from '@/lib/db/schema'
import { withSystem, type Actor, type Tx } from '@/lib/db/withTenant'
import { nextCertNo } from '@/lib/numbering'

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
}

export async function getEligibility(tx: Tx, registrationId: string): Promise<Eligibility> {
  const res = await tx.execute<{
    fee_balance: number; attendance_pct: number; min_attendance_pct: number; sessions_total: number; capstone_ok: boolean; registration_status: string
  }>(sql`select fee_balance, attendance_pct, min_attendance_pct, sessions_total, capstone_ok, registration_status
         from v_certificate_eligibility where registration_id = ${registrationId}`)
  const r = res.rows[0]
  if (!r) throw new Error('Registration not found')
  const reasons: string[] = []
  if (r.registration_status !== 'active' && r.registration_status !== 'completed') reasons.push(`Registration is ${r.registration_status.replace('_', ' ')}`)
  if (r.fee_balance > 0) reasons.push(`Fees: ${inr(r.fee_balance)} pending`)
  if (r.sessions_total === 0) reasons.push('Attendance: no classes recorded yet')
  else if (r.attendance_pct < r.min_attendance_pct) reasons.push(`Attendance: ${r.attendance_pct}% (need ${r.min_attendance_pct}%)`)
  if (!r.capstone_ok) reasons.push('Capstone project: not approved by trainer')
  return {
    registrationId, eligible: reasons.length === 0, reasons, feeBalance: r.fee_balance, attendancePct: r.attendance_pct,
    minAttendancePct: r.min_attendance_pct, sessionsTotal: r.sessions_total, capstoneOk: r.capstone_ok,
  }
}

export async function requestCertificate(tx: Tx, actor: Actor, registrationId: string) {
  assertCan(actor.role, 'create', 'certificate')
  const [reg] = await tx.select().from(registrations).where(eq(registrations.id, registrationId))
  if (!reg) throw new Error('Registration not found')
  const [issued] = await tx.select({ id: certificates.id }).from(certificates).where(eq(certificates.registrationId, registrationId))
  if (issued) throw new Error('A certificate has already been issued for this registration')
  const [open] = await tx.select({ id: certificateRequests.id }).from(certificateRequests).where(and(eq(certificateRequests.registrationId, registrationId), eq(certificateRequests.status, 'pending')))
  if (open) throw new Error('A request is already pending')
  const el = await getEligibility(tx, registrationId)
  const [req] = await tx
    .insert(certificateRequests)
    .values({ branchId: reg.branchId, registrationId, requestedBy: actor.userId, blockingReasons: el.reasons })
    .returning()
  await audit(tx, actor, { action: 'request', entity: 'certificate_request', entityId: req.id, after: { eligible: el.eligible, reasons: el.reasons } })
  return { request: req, eligibility: el }
}

/** Manager sign-off. Re-checks eligibility now - the request-time snapshot is not trusted. */
export async function approveCertificate(tx: Tx, actor: Actor, requestId: string) {
  assertCan(actor.role, 'approve', 'certificate')
  const [req] = await tx.select().from(certificateRequests).where(eq(certificateRequests.id, requestId)).for('update')
  if (!req) throw new Error('Request not found')
  if (req.status !== 'pending') throw new Error(`Request is already ${req.status}`)
  const el = await getEligibility(tx, req.registrationId)
  if (!el.eligible) throw new Error(`Not eligible: ${el.reasons.join('; ')}`)

  const [branch] = await tx.select().from(branches).where(eq(branches.id, req.branchId))
  const certNo = await nextCertNo(tx, req.branchId, branch.code)
  const issuedAt = new Date()
  const [cert] = await tx
    .insert(certificates)
    .values({ certNo, branchId: req.branchId, registrationId: req.registrationId, requestId: req.id, issuedAt, issuedBy: actor.userId, verificationHash: certHash(certNo, req.registrationId, issuedAt) })
    .returning()
  await tx.update(certificateRequests).set({ status: 'approved', decidedBy: actor.userId, decidedAt: new Date() }).where(eq(certificateRequests.id, req.id))
  await audit(tx, actor, { action: 'issue', entity: 'certificate', entityId: cert.id, after: { certNo } })
  return cert
}

export async function rejectCertificate(tx: Tx, actor: Actor, requestId: string, reason: string) {
  assertCan(actor.role, 'approve', 'certificate')
  if (!reason.trim()) throw new Error('A reason is required')
  const [req] = await tx.select().from(certificateRequests).where(eq(certificateRequests.id, requestId)).for('update')
  if (!req) throw new Error('Request not found')
  if (req.status !== 'pending') throw new Error(`Request is already ${req.status}`)
  await tx.update(certificateRequests).set({ status: 'rejected', decidedBy: actor.userId, decidedAt: new Date(), rejectionReason: reason }).where(eq(certificateRequests.id, requestId))
  await audit(tx, actor, { action: 'reject', entity: 'certificate_request', entityId: requestId, after: { reason } })
}

export async function revokeCertificate(tx: Tx, actor: Actor, certificateId: string, reason: string) {
  assertCan(actor.role, 'approve', 'certificate')
  if (!reason.trim()) throw new Error('A reason is required')
  const [c] = await tx.update(certificates).set({ isRevoked: true, revokedReason: reason }).where(eq(certificates.id, certificateId)).returning()
  if (!c) throw new Error('Certificate not found')
  await audit(tx, actor, { action: 'revoke', entity: 'certificate', entityId: c.id, after: { reason } })
  return c
}

export type CertOverviewRow = {
  registrationId: string; regNo: string; name: string; course: string
  eligibility: Eligibility
  requestId: string | null; requestStatus: string | null
  certificateId: string | null; certNo: string | null; verificationHash: string | null; revoked: boolean
  hasLogin: boolean; email: string | null
}

/** One row per registration: eligibility (from the view) + request/certificate state. */
export async function certificateOverview(tx: Tx, actor: Actor): Promise<CertOverviewRow[]> {
  assertCan(actor.role, 'read', 'certificate')
  const regs = await tx
    .select({ id: registrations.id, regNo: registrations.regNo, first: persons.firstName, last: persons.lastName, course: courses.title, dept: departments.name, userId: persons.userId, email: persons.email })
    .from(registrations)
    .innerJoin(persons, eq(persons.id, registrations.personId))
    .innerJoin(departments, eq(departments.id, registrations.departmentId))
    .leftJoin(courses, eq(courses.id, registrations.courseId))
    .orderBy(registrations.createdAt)
  const reqs = await tx.select().from(certificateRequests).orderBy(certificateRequests.requestedAt)
  const certs = await tx.select().from(certificates)
  const out: CertOverviewRow[] = []
  for (const r of regs) {
    const latest = [...reqs].reverse().find((q) => q.registrationId === r.id)
    const cert = certs.find((c) => c.registrationId === r.id)
    out.push({
      registrationId: r.id, regNo: r.regNo, name: `${r.first} ${r.last ?? ''}`.trim(), course: r.course ?? r.dept,
      eligibility: await getEligibility(tx, r.id),
      requestId: latest?.id ?? null, requestStatus: latest?.status ?? null,
      certificateId: cert?.id ?? null, certNo: cert?.certNo ?? null, verificationHash: cert?.verificationHash ?? null, revoked: cert?.isRevoked ?? false,
      hasLogin: !!r.userId, email: r.email,
    })
  }
  return out
}

export type Verification =
  | { found: false }
  | { found: true; revoked: boolean; certNo: string; name: string; course: string; branch: string; issuedAt: string; revokedReason: string | null }

/** Public check (no login). Looks up by hash, then re-derives the HMAC so a tampered row cannot pass. */
export const verifyCertificate = (hash: string): Promise<Verification> => withSystem((tx) => verifyCertificateIn(tx, hash))

export async function verifyCertificateIn(tx: Tx, hash: string): Promise<Verification> {
  if (!/^[0-9a-f]{64}$/.test(hash)) return { found: false }
  {
    const [c] = await tx.select().from(certificates).where(eq(certificates.verificationHash, hash))
    if (!c || !hashMatches(certHash(c.certNo, c.registrationId, c.issuedAt), hash)) return { found: false } as const
    const [row] = await tx
      .select({ first: persons.firstName, last: persons.lastName, course: courses.title, dept: departments.name, branch: branches.name })
      .from(registrations)
      .innerJoin(persons, eq(persons.id, registrations.personId))
      .innerJoin(departments, eq(departments.id, registrations.departmentId))
      .innerJoin(branches, eq(branches.id, registrations.branchId))
      .leftJoin(courses, eq(courses.id, registrations.courseId))
      .where(eq(registrations.id, c.registrationId))
    return {
      found: true, revoked: c.isRevoked, revokedReason: c.revokedReason, certNo: c.certNo,
      name: `${row.first} ${row.last ?? ''}`.trim(), course: row.course ?? row.dept, branch: row.branch, issuedAt: c.issuedAt.toISOString(),
    } as const
  }
}
