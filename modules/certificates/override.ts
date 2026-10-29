// Head office completes what is missing for a certificate itself, from the certificate desk, and issues it:
//   course end date   registrations.expected_end_date (today or earlier, so the course counts as over)
//   attendance        classes held / attended added to the carried-in attendance (prior_sessions / prior_present)
//   capstone project  an approved capstone (title and tools, printed on the project certificate), approved by head office
//   course name       printed on the certificate instead of the course's own (null: the course's)
//   issue date        today, the course end date, or another day (never in the future)
// Then, when nothing else blocks (fees, on hold, syllabus), the request is made (or the open one used) and the
// certificate issued, the usual way: the same checks run again in requestCertificate / approveCertificate.
import { and, eq, sql } from 'drizzle-orm'
import { audit } from '@/lib/audit'
import { assessments, certificateRequests, certificates, registrations } from '@/lib/db/schema'
import type { Actor, Tx } from '@/lib/db/withTenant'
import { todayIST } from '@/modules/fees/plan'
import { approveCertificate, certificateWording, getEligibility, requestCertificate, splitTools } from './service'

export const isHeadOffice = (a: Actor) => a.role === 'super_admin' || !!a.roles?.includes('super_admin')

export type CertFixInput = {
  endDate?: string | null
  attendance?: { classes: number; present: number } | null
  capstone?: { title: string; tools?: string | null } | null
  courseTitle?: string | null
  /** 'today' (default), 'end' (the course end date) or a yyyy-mm-dd day */
  issueDate?: string | null
  issue?: boolean
}
export type CertFixResult = { certNo: string | null; requestId: string | null; reasons: string[] }

export async function fixAndIssueCertificate(tx: Tx, actor: Actor, registrationId: string, input: CertFixInput): Promise<CertFixResult> {
  if (!isHeadOffice(actor)) throw new Error('Only head office (super admin) can complete these for a student')
  const [reg] = await tx.select({ id: registrations.id, branchId: registrations.branchId, end: registrations.expectedEndDate }).from(registrations).where(eq(registrations.id, registrationId)).for('update')
  if (!reg) throw new Error('Registration not found')
  const [issued] = await tx.select({ id: certificates.id }).from(certificates).where(and(eq(certificates.registrationId, registrationId), eq(certificates.isRevoked, false)))
  if (issued) throw new Error('A certificate has already been issued for this registration')

  if (input.endDate) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.endDate) || Number.isNaN(Date.parse(input.endDate))) throw new Error('Course end date: pick a date')
    if (input.endDate > todayIST()) throw new Error('Course end date: today or earlier, so the course counts as over')
    await tx.update(registrations).set({ expectedEndDate: input.endDate }).where(eq(registrations.id, registrationId))
    await audit(tx, actor, { action: 'cert_fix_end_date', entity: 'registration', entityId: registrationId, before: { expectedEndDate: reg.end }, after: { expectedEndDate: input.endDate } })
  }
  if (input.attendance) {
    const { classes, present } = input.attendance
    if (!Number.isInteger(classes) || !Number.isInteger(present) || classes < 1 || classes > 1000 || present < 0 || present > classes) throw new Error('Attendance: classes held from 1, and attended no more than held')
    await tx.update(registrations).set({ priorSessions: sql`${registrations.priorSessions} + ${classes}`, priorPresent: sql`${registrations.priorPresent} + ${present}` }).where(eq(registrations.id, registrationId))
    await audit(tx, actor, { action: 'cert_fix_attendance', entity: 'registration', entityId: registrationId, after: { classes, present } })
  }
  if (input.capstone) {
    const title = input.capstone.title.trim().replace(/\s+/g, ' ').slice(0, 200)
    if (title.length < 2) throw new Error('Capstone project: write its title')
    const tools = splitTools(input.capstone.tools ?? '').join(', ') || null
    const [a] = await tx.insert(assessments).values({ branchId: reg.branchId, registrationId, kind: 'capstone', title, tools, approvedBy: actor.userId, approvedAt: new Date(), createdBy: actor.userId }).returning({ id: assessments.id })
    await audit(tx, actor, { action: 'cert_fix_capstone', entity: 'assessment', entityId: a.id, after: { title, tools } })
  }

  const el = await getEligibility(tx, registrationId)
  if (!input.issue || !el.eligible) return { certNo: null, requestId: null, reasons: el.reasons }

  const today = todayIST()
  const day = !input.issueDate || input.issueDate === 'today' ? today : input.issueDate === 'end' ? el.courseEnd : input.issueDate
  if (!day) throw new Error('Issue date: this course has no end date: set it, or issue it today')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day))) throw new Error('Issue date: pick a date')
  if (day > today) throw new Error('Issue date: today or earlier')
  // the day in India: now when it is today, else midday that day
  const issuedAt = day === today ? new Date() : new Date(`${day}T12:00:00+05:30`)

  const title = input.courseTitle?.trim().replace(/\s+/g, ' ').slice(0, 150) || null
  if (title !== null && title.length < 2) throw new Error('Course name: write the name to print')
  const def = await certificateWording(tx, registrationId)
  const certCourseTitle = title && title !== def?.course ? title : null
  const [open] = await tx.select({ id: certificateRequests.id }).from(certificateRequests).where(and(eq(certificateRequests.registrationId, registrationId), eq(certificateRequests.status, 'pending')))
  if (open && title) await tx.update(certificateRequests).set({ certCourseTitle }).where(eq(certificateRequests.id, open.id))
  const requestId = open?.id ?? (await requestCertificate(tx, actor, registrationId, title ? { courseTitle: title } : undefined)).request.id
  const cert = await approveCertificate(tx, actor, requestId, { issuedAt })
  if (title || day !== today) await audit(tx, actor, { action: 'cert_fix_wording', entity: 'certificate', entityId: cert.id, after: { courseTitle: certCourseTitle, issuedOn: day } })
  return { certNo: cert.certNo, requestId, reasons: [] }
}
