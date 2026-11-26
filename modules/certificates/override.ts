// Head office completes what is missing for a certificate itself, from the certificate desk, and issues it:
//   course end date   registrations.expected_end_date (today or earlier, so the course counts as over)
//   attendance        classes held / attended added to the carried-in attendance (prior_sessions / prior_present)
//   capstone project  an approved capstone (title and tools, printed on the project certificate), approved by head office
//   syllabus          every topic of the course marked done, on the trainer's side and the student's (both are needed)
//   course name       printed on the certificate instead of the course's own (null: the course's)
//   issue date        today, the course end date, or another day (never in the future)
// Then, when nothing else blocks (fees, on hold), the request is made (or the open one used) and the
// certificate issued, the usual way: the same checks run again in requestCertificate / approveCertificate.
import { and, eq, sql } from 'drizzle-orm'
import { audit } from '@/lib/audit'
import { assessments, certificateRequests, certificates, courseTopics, registrations, studentTopicMarks, studentTopics } from '@/lib/db/schema'
import type { Actor, Tx } from '@/lib/db/withTenant'
import { todayIST } from '@/modules/fees/plan'
import { approveCertificate, certificateWording, getEligibility, requestCertificate, splitTools } from './service'

export const isHeadOffice = (a: Actor) => a.role === 'super_admin' || !!a.roles?.includes('super_admin')

export type CertFixInput = {
  endDate?: string | null
  attendance?: { classes: number; present: number } | null
  capstone?: { title: string; tools?: string | null } | null
  /** mark every syllabus topic done (trainer's and student's tick) */
  syllabus?: boolean
  courseTitle?: string | null
  /** 'today' (default), 'end' (the course end date) or a yyyy-mm-dd day */
  issueDate?: string | null
  issue?: boolean
}
export type CertFixResult = { certNo: string | null; requestId: string | null; reasons: string[] }

export async function fixAndIssueCertificate(tx: Tx, actor: Actor, registrationId: string, input: CertFixInput): Promise<CertFixResult> {
  if (!isHeadOffice(actor)) throw new Error('Only head office (super admin) can complete these for a student')
  const [reg] = await tx.select({ id: registrations.id, branchId: registrations.branchId, end: registrations.expectedEndDate, courseId: registrations.courseId }).from(registrations).where(eq(registrations.id, registrationId)).for('update')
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
  if (input.syllabus && reg.courseId) {
    const topics = await tx.select({ id: courseTopics.id }).from(courseTopics).where(eq(courseTopics.courseId, reg.courseId))
    if (topics.length) {
      const today = todayIST()
      const marked = await tx.insert(studentTopicMarks)
        .values(topics.map((t) => ({ registrationId, topicId: t.id, branchId: reg.branchId, coveredOn: today, markedBy: actor.userId })))
        .onConflictDoNothing().returning({ id: studentTopicMarks.topicId })
      const ticked = await tx.insert(studentTopics)
        .values(topics.map((t) => ({ registrationId, topicId: t.id, branchId: reg.branchId })))
        .onConflictDoNothing().returning({ id: studentTopics.topicId })
      await audit(tx, actor, { action: 'cert_fix_syllabus', entity: 'registration', entityId: registrationId, after: { topics: topics.length, trainerMarked: marked.length, studentMarked: ticked.length } })
    }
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

export type BulkCertInput = {
  /** used only where it is missing: course end date today; this attendance; a project named after the course; the syllabus all done */
  attendance: { classes: number; present: number }
  projectTitle: string // {course} = the student's course
  issueDate: 'today' | 'end'
}
export type BulkCertResult = { issued: { registrationId: string; name: string; certNo: string; requestId: string }[]; notIssued: { registrationId: string; name: string; reasons: string[] }[] }

/**
 * Head office issues many at once: for each student, what is missing (course end date, attendance, capstone project) is
 * filled in as given (and the syllabus marked done), and the certificate issued. A student who still cannot have one
 * (fees due, on hold, already issued) is left exactly as they were, with the reasons.
 */
export async function bulkFixAndIssue(tx: Tx, actor: Actor, registrationIds: string[], input: BulkCertInput): Promise<BulkCertResult> {
  if (!isHeadOffice(actor)) throw new Error('Only head office (super admin) can issue in bulk')
  const ids = [...new Set(registrationIds)]
  if (!ids.length) throw new Error('Pick the students first')
  if (ids.length > 200) throw new Error('At most 200 students at a time')
  const out: BulkCertResult = { issued: [], notIssued: [] }
  const today = todayIST()
  for (const id of ids) {
    const [r] = (await tx.execute<{ name: string; course: string; end: string | null }>(sql`
      select trim(p.first_name || ' ' || coalesce(p.last_name, '')) as name, coalesce(c.title, r.custom_course_title, d.name) as course, r.expected_end_date::text as "end"
      from registrations r join persons p on p.id = r.person_id join departments d on d.id = r.department_id left join courses c on c.id = r.course_id
      where r.id = ${id}`)).rows
    if (!r) { out.notIssued.push({ registrationId: id, name: '—', reasons: ['Registration not found'] }); continue }
    await tx.execute(sql`savepoint bulk_cert`)
    try {
      const el = await getEligibility(tx, id)
      const res = await fixAndIssueCertificate(tx, actor, id, {
        // no end date: the one worked out from the course's length when it has passed, else today
        endDate: r.end && r.end <= today ? null : el.courseEnd && el.courseEnd <= today ? el.courseEnd : today,
        attendance: el.sessionsTotal === 0 || el.attendancePct < el.minAttendancePct ? input.attendance : null,
        capstone: el.capstoneOk ? null : { title: input.projectTitle.replace(/\{course\}/g, r.course) },
        syllabus: el.syllabusCovered < el.syllabusTotal,
        issueDate: input.issueDate,
        issue: true,
      })
      if (res.certNo && res.requestId) {
        await tx.execute(sql`release savepoint bulk_cert`)
        out.issued.push({ registrationId: id, name: r.name, certNo: res.certNo, requestId: res.requestId })
      } else {
        await tx.execute(sql`rollback to savepoint bulk_cert`)
        out.notIssued.push({ registrationId: id, name: r.name, reasons: res.reasons })
      }
    } catch (e) {
      await tx.execute(sql`rollback to savepoint bulk_cert`)
      out.notIssued.push({ registrationId: id, name: r.name, reasons: [e instanceof Error ? e.message : 'Could not issue'] })
    }
  }
  return out
}
