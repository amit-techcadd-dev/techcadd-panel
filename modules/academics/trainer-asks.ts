// What a trainer sends about a student of their batch (migration 0174):
//   - a new class time: the student now comes at another time (or for longer) and the registration still has the old
//     one. The counselor (Edit registrations) approves it, and the registration takes it, or turns it down.
//   - course complete: sent only when attendance (at least the certificate minimum), the syllabus (every topic ticked by
//     the trainer and the student) and the capstone project (approved) are all done; otherwise the trainer is told
//     exactly what is missing. It tells the academic manager and the student's counselor (the bell, and the
//     "Requests from Trainers" page), who take it from there (mark the course completed, the certificate).
import { sql } from 'drizzle-orm'
import { z } from 'zod'
import { audit } from '@/lib/audit'
import { assertCan, can } from '@/lib/auth/permissions'
import type { Actor, Tx } from '@/lib/db/withTenant'
import { classWindowText } from '@/lib/class-time'
import { updateRegistrationOptions } from '@/modules/registrations/service'
import { markCompleted } from '@/modules/registrations/completion'

const uuid = z.string().uuid()
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Class start time: HH:MM')

/** The batch, if this person teaches it (or works on every batch), with the student in it; the student's branch. */
export async function myStudent(tx: Tx, actor: Actor, batchId: string, registrationId: string) {
  if (!can(actor, 'read', 'teaching')) throw new Error('Forbidden: teaching')
  const [b] = (await tx.execute<{ id: string; trainer_id: string | null; branch_id: string; name: string }>(sql`
    select b.id, b.trainer_id, r.branch_id, trim(p.first_name || ' ' || coalesce(p.last_name, '')) as name
    from batches b join batch_members m on m.batch_id = b.id join registrations r on r.id = m.registration_id join persons p on p.id = r.person_id
    where b.id = ${uuid.parse(batchId)} and r.id = ${uuid.parse(registrationId)}`)).rows
  if (!b) throw new Error('This student is not in this batch')
  if (b.trainer_id !== actor.userId && !can(actor, 'all', 'batch')) throw new Error('Only the batch’s trainer can send this')
  return b
}

// ---- a new class time ---------------------------------------------------------------------------------------------

export const timeAskInput = z.object({
  batchId: uuid, registrationId: uuid, start: hhmm,
  minutes: z.number().int().min(15, 'At least 15 minutes').max(720),
  days: z.number().int().min(1).max(7).nullable().optional(),
  note: z.string().trim().max(300).nullable().optional(),
})
export type TimeAskInput = z.input<typeof timeAskInput>

export async function askClassTime(tx: Tx, actor: Actor, raw: TimeAskInput) {
  const v = timeAskInput.parse(raw)
  const s = await myStudent(tx, actor, v.batchId, v.registrationId)
  const [cur] = (await tx.execute<{ start: string | null; minutes: number | null }>(sql`select class_start_time as start, class_minutes_per_day as minutes from registrations where id = ${v.registrationId}`)).rows
  if (cur?.start === v.start && cur?.minutes === v.minutes && !v.days) throw new Error('That is already the student’s class time')
  const [open] = (await tx.execute(sql`select 1 from class_time_requests where registration_id = ${v.registrationId} and status = 'pending'`)).rows
  if (open) throw new Error(`A new time for ${s.name} is already waiting for the counselor`)
  const [row] = (await tx.execute<{ id: string }>(sql`
    insert into class_time_requests (branch_id, registration_id, batch_id, requested_by, class_start_time, class_minutes, class_days, note)
    values (${s.branch_id}, ${v.registrationId}, ${v.batchId}, ${actor.userId}, ${v.start}, ${v.minutes}, ${v.days ?? null}, ${v.note || null}) returning id`)).rows
  await audit(tx, actor, { action: 'ask_class_time', entity: 'registration', entityId: v.registrationId, after: { start: v.start, minutes: v.minutes, days: v.days ?? null } })
  return row.id
}

export type TimeAsk = {
  id: string; registrationId: string; regNo: string; student: string; batch: string | null; by: string
  now: string | null; asked: string; days: number | null; note: string | null; status: string; at: string
  decidedBy: string | null; decisionNote: string | null
}

export async function listTimeAsks(tx: Tx, actor: Actor, open = true): Promise<TimeAsk[]> {
  if (!can(actor, 'update', 'registration') && !can(actor, 'all', 'batch') && !can(actor, 'read', 'teaching')) throw new Error('Forbidden')
  // a trainer (no other say) sees only what they sent
  const mineOnly = !can(actor, 'update', 'registration') && !can(actor, 'all', 'batch')
  const rows = (await tx.execute<{ id: string; registration_id: string; reg_no: string; student: string; batch: string | null; by: string; start: string | null; minutes: number | null
    class_start_time: string; class_minutes: number; class_days: number | null; note: string | null; status: string; at: string; decided: string | null; decision_note: string | null }>(sql`
    select q.id, q.registration_id, r.reg_no, trim(p.first_name || ' ' || coalesce(p.last_name, '')) as student, b.name as batch, u.name as by,
      r.class_start_time as start, r.class_minutes_per_day as minutes, q.class_start_time, q.class_minutes, q.class_days, q.note, q.status, q.created_at::text as at,
      d.name as decided, q.decision_note
    from class_time_requests q join registrations r on r.id = q.registration_id join persons p on p.id = r.person_id join users u on u.id = q.requested_by
      left join batches b on b.id = q.batch_id left join users d on d.id = q.decided_by
    where ${open ? sql`q.status = 'pending'` : sql`q.status <> 'pending' and q.created_at > now() - interval '60 days'`}
      and (${!mineOnly} or q.requested_by = ${actor.userId})
      and (${actor.role !== 'super_admin' || !actor.branchId} or q.branch_id = ${actor.branchId ?? null}::uuid)
    order by q.created_at desc limit 300`)).rows
  return rows.map((r) => ({ id: r.id, registrationId: r.registration_id, regNo: r.reg_no, student: r.student, batch: r.batch, by: r.by,
    now: r.start ? classWindowText(r.start, r.minutes) : null, asked: classWindowText(r.class_start_time, r.class_minutes), days: r.class_days, note: r.note, status: r.status, at: r.at,
    decidedBy: r.decided, decisionNote: r.decision_note }))
}

/** The counselor's answer: approved, the registration takes the new time (the finish date follows a new length). */
export async function decideTimeAsk(tx: Tx, actor: Actor, id: string, approve: boolean, note: string | null) {
  assertCan(actor, 'update', 'registration')
  const [q] = (await tx.execute<{ id: string; registration_id: string; class_start_time: string; class_minutes: number; class_days: number | null; status: string }>(sql`
    select id, registration_id, class_start_time, class_minutes, class_days, status from class_time_requests where id = ${uuid.parse(id)} for update`)).rows
  if (!q) throw new Error('Request not found')
  if (q.status !== 'pending') throw new Error('This request is already answered')
  if (!approve && (note ?? '').trim().length < 3) throw new Error('Say why it is turned down')
  if (approve) {
    const [r] = (await tx.execute<{ project_certificate: boolean; class_mode_id: string | null }>(sql`select project_certificate, class_mode_id from registrations where id = ${q.registration_id}`)).rows
    if (!r) throw new Error('Registration not found')
    await updateRegistrationOptions(tx, actor, q.registration_id, { projectCertificate: r.project_certificate, classModeId: r.class_mode_id,
      classStartTime: q.class_start_time, classMinutesPerDay: q.class_minutes, ...(q.class_days ? { classDaysPerWeek: q.class_days } : {}) })
  }
  await tx.execute(sql`update class_time_requests set status = ${approve ? 'approved' : 'rejected'}, decided_by = ${actor.userId}, decided_at = now(), decision_note = ${note?.trim() || null} where id = ${q.id}`)
  await audit(tx, actor, { action: approve ? 'approve_class_time' : 'reject_class_time', entity: 'registration', entityId: q.registration_id, after: { requestId: q.id, note } })
}

// ---- course complete ----------------------------------------------------------------------------------------------

export type CompleteCheck = {
  attendance: { pct: number; min: number; ok: boolean }
  syllabus: { covered: number; total: number; ok: boolean }
  capstone: { ok: boolean }
  missing: string[]
}

/** The three things a trainer answers for, by the same rules as the certificate (v_certificate_eligibility). */
export async function completeCheck(tx: Tx, registrationId: string): Promise<CompleteCheck> {
  const [e] = (await tx.execute<{ attendance_pct: number | null; min_attendance_pct: number; capstone_ok: boolean; syllabus_total: number; syllabus_covered: number; syllabus_done: boolean; sessions_total: number }>(sql`
    select attendance_pct, min_attendance_pct, capstone_ok, syllabus_total, syllabus_covered, syllabus_done, sessions_total from v_certificate_eligibility where registration_id = ${uuid.parse(registrationId)}`)).rows
  if (!e) throw new Error('Registration not found')
  const pct = Number(e.attendance_pct ?? 0), min = Number(e.min_attendance_pct)
  const attendance = { pct, min, ok: Number(e.sessions_total) > 0 && pct >= min }
  const syllabus = { covered: Number(e.syllabus_covered), total: Number(e.syllabus_total), ok: !!e.syllabus_done && Number(e.syllabus_total) > 0 }
  const capstone = { ok: !!e.capstone_ok }
  const missing: string[] = []
  if (!attendance.ok) missing.push(Number(e.sessions_total) ? `Attendance ${pct}% (at least ${min}% is needed)` : 'Attendance: no class marked yet')
  if (!syllabus.ok) missing.push(syllabus.total ? `Syllabus: ${syllabus.covered} of ${syllabus.total} topics complete (each ticked by you and by the student)` : 'Syllabus: this course has no syllabus in the panel')
  if (!capstone.ok) missing.push('Capstone project not approved yet')
  return { attendance, syllabus, capstone, missing }
}

export async function askCourseComplete(tx: Tx, actor: Actor, batchId: string, registrationId: string) {
  const s = await myStudent(tx, actor, batchId, registrationId)
  const c = await completeCheck(tx, registrationId)
  if (c.missing.length) throw new Error(`${s.name}’s course is not complete yet:\n• ${c.missing.join('\n• ')}`)
  const [open] = (await tx.execute(sql`select 1 from course_complete_requests where registration_id = ${registrationId}::uuid and status = 'open'`)).rows
  if (open) throw new Error(`Already sent: the academic manager and the counselor have been told ${s.name}’s course is complete`)
  await tx.execute(sql`insert into course_complete_requests (branch_id, registration_id, batch_id, requested_by, checks)
    values (${s.branch_id}, ${registrationId}::uuid, ${batchId}::uuid, ${actor.userId}, ${JSON.stringify(c)}::jsonb)`)
  await audit(tx, actor, { action: 'ask_course_complete', entity: 'registration', entityId: registrationId, after: c })
  return c
}

export type CompleteAsk = { id: string; registrationId: string; regNo: string; student: string; course: string | null; batch: string | null; by: string; at: string; status: string; regStatus: string; checks: CompleteCheck }

export async function listCompleteAsks(tx: Tx, actor: Actor, open = true): Promise<CompleteAsk[]> {
  if (!can(actor, 'update', 'registration') && !can(actor, 'all', 'batch') && !can(actor, 'read', 'teaching')) throw new Error('Forbidden')
  const manager = can(actor, 'all', 'batch')
  const counselor = can(actor, 'update', 'registration')
  const rows = (await tx.execute<{ id: string; registration_id: string; reg_no: string; student: string; course: string | null; batch: string | null; by: string; at: string; status: string; reg_status: string; checks: CompleteCheck }>(sql`
    select q.id, q.registration_id, r.reg_no, trim(p.first_name || ' ' || coalesce(p.last_name, '')) as student, coalesce(c.title, r.custom_course_title) as course,
      b.name as batch, u.name as by, q.created_at::text as at, q.status, r.status::text as reg_status, q.checks
    from course_complete_requests q join registrations r on r.id = q.registration_id join persons p on p.id = r.person_id join users u on u.id = q.requested_by
      left join courses c on c.id = r.course_id left join batches b on b.id = q.batch_id
    where ${open ? sql`q.status = 'open'` : sql`q.status = 'done' and q.created_at > now() - interval '60 days'`}
      and (${manager || counselor} or q.requested_by = ${actor.userId})
      and (${actor.role !== 'super_admin' || !actor.branchId} or q.branch_id = ${actor.branchId ?? null}::uuid)
    order by q.created_at desc limit 300`)).rows
  return rows.map((r) => ({ id: r.id, registrationId: r.registration_id, regNo: r.reg_no, student: r.student, course: r.course, batch: r.batch, by: r.by, at: r.at, status: r.status, regStatus: r.reg_status, checks: r.checks }))
}

/** The academic manager or the counselor has taken it from there. */
export async function closeCompleteAsk(tx: Tx, actor: Actor, id: string) {
  if (!can(actor, 'update', 'registration') && !can(actor, 'all', 'batch')) throw new Error('Forbidden')
  const r = await tx.execute<{ registration_id: string }>(sql`update course_complete_requests set status = 'done', done_by = ${actor.userId}, done_at = now() where id = ${uuid.parse(id)} and status = 'open' returning registration_id`)
  if (!r.rows.length) throw new Error('Already done')
  // whoever may complete a course: the registration is completed now (the trainer's checks passed when they asked)
  if (can(actor, 'complete', 'registration')) {
    const [reg] = (await tx.execute<{ status: string }>(sql`select status from registrations where id = ${r.rows[0].registration_id}`)).rows
    if (reg && (reg.status === 'active' || reg.status === 'on_hold')) await markCompleted(tx, actor, { registrationId: r.rows[0].registration_id, note: 'The trainer marked the course complete (attendance, syllabus and project checked)' })
    return { completed: true }
  }
  return { completed: false }
}

/** The bell: what waits for this person. */
export async function trainerAskCounts(tx: Tx, actor: Actor): Promise<{ time: number; complete: number }> {
  const all = actor.role === 'super_admin' && !actor.branchId
  const time = can(actor, 'update', 'registration') ? Number((await tx.execute<{ n: number }>(sql`select count(*)::int as n from class_time_requests where status = 'pending' and (${all} or branch_id = ${actor.branchId ?? null}::uuid or ${can(actor, 'online', 'batch')})`)).rows[0]?.n ?? 0) : 0
  // the academic manager: every one of the branch; a counselor: the students they admitted (or that count for them)
  let complete = 0
  if (can(actor, 'all', 'batch')) complete = Number((await tx.execute<{ n: number }>(sql`select count(*)::int as n from course_complete_requests where status = 'open' and (${all} or branch_id = ${actor.branchId ?? null}::uuid or ${can(actor, 'online', 'batch')})`)).rows[0]?.n ?? 0)
  else if (can(actor, 'update', 'registration')) complete = Number((await tx.execute<{ n: number }>(sql`select count(*)::int as n from course_complete_requests q join registrations r on r.id = q.registration_id
    where q.status = 'open' and (r.created_by = ${actor.userId} or r.credit_to = ${actor.userId})`)).rows[0]?.n ?? 0)
  return { time, complete }
}
