// Batches, sessions, attendance and assessments. Attendance % itself lives only in v_attendance_pct (P6).
import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import { z } from 'zod'
import { audit } from '@/lib/audit'
import { assertCan, can } from '@/lib/auth/permissions'
import { assessments, attendance, batchMembers, batches, classSessions, registrations } from '@/lib/db/schema'
import { withBranchReach, type Actor, type Tx } from '@/lib/db/withTenant'
import { monthIST, todayIST } from '@/lib/ist'
import { PROJECT_PLACEHOLDER } from '@/lib/project-title'
import { classWindowText, fitsBatch } from '@/lib/class-time'
import { assertRunsOnline, isOnlineStudent } from './online-cover'
import { courseAttendance } from './course-attendance'
import { onlineOnly } from './trainer-board'
import { classDayInfo, holidayOf, holidaysOf, myStandIns, standsIn, type ClassDayInfo } from './class-days'

const uuid = z.string().uuid()
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const optText = z.string().trim().max(300).optional().nullable()
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM (24-hour)')

export const createBatchInput = z.object({
  name: z.string().trim().min(2).max(80),
  departmentId: uuid,
  /** ignored: a batch has no course or syllabus of its own (each student follows their own course) */
  courseId: uuid.optional().nullable(),
  remark: optText,
  trainerId: uuid.optional().nullable(),
  timing: optText,
  startDate: isoDate.optional().nullable(),
  capacity: z.number().int().positive().optional().nullable(),
  days: z.array(z.number().int().min(1).max(7)).max(7).optional().nullable(), // ISO weekdays, 1 = Monday
  startTime: hhmm.optional().nullable(),
  endTime: hhmm.optional().nullable(),
  room: z.string().trim().max(40).optional().nullable(),
  isOnline: z.boolean().optional(),
}).superRefine((v, ctx) => {
  const any = !!(v.days?.length || v.startTime || v.endTime)
  if (any && !(v.days?.length && v.startTime && v.endTime)) ctx.addIssue({ code: 'custom', path: ['days'], message: 'A schedule needs days, a start time and an end time' })
  if (v.startTime && v.endTime && v.endTime <= v.startTime) ctx.addIssue({ code: 'custom', path: ['endTime'], message: 'End time must be after the start time' })
})
export type CreateBatchInput = z.input<typeof createBatchInput>

const needBranch = (a: Actor) => {
  if (!a.branchId) throw new Error('Choose a branch first (super admin must act inside a branch)')
  return a.branchId
}

/** Who works on every batch of the branch ("Every batch"); anyone else (a trainer) only on their own. */
const everyBatch = (actor: Actor) => can(actor, 'all', 'batch')
/** The batch, if this person works on it: every batch, their own, or (on that day, else today) one they stand in for. */
async function assertBatchAccess(tx: Tx, actor: Actor, batchId: string, day?: string) {
  const [b] = await tx.select().from(batches).where(eq(batches.id, batchId))
  if (!b) throw new Error('Batch not found')
  if (!everyBatch(actor) && b.trainerId !== actor.userId && !(await standsIn(tx, actor.userId, b.id, day)))
    throw new Error(day ? 'Forbidden: this is not your batch on that day' : 'Forbidden: this is not your batch')
  return b
}

/**
 * Attendance and the syllabus ticks are the trainer's own: the batch's trainer, whoever stands in for them that day, or
 * someone given "Mark in other trainers' batches" (attendance:all, head office). The academic managers see them in
 * Class Management but do not mark them.
 */
export async function assertMarksBatch(tx: Tx, actor: Actor, b: { id: string; trainerId: string | null }, day?: string) {
  if (can(actor, 'all', 'attendance') || (b.trainerId && b.trainerId === actor.userId) || (await standsIn(tx, actor.userId, b.id, day))) return
  throw new Error('Only the batch’s trainer marks its attendance and syllabus (the academic manager sees them in Class Management)')
}

export async function createBatch(tx: Tx, actor: Actor, raw: CreateBatchInput) {
  assertCan(actor, 'create', 'batch')
  const input = createBatchInput.parse(raw)
  const days = input.days?.length ? [...new Set(input.days)].sort() : null
  const branchId = needBranch(actor)
  if (input.isOnline) await assertRunsOnline(tx, actor, branchId)
  if (days) await assertNoClash(tx, { days, startTime: input.startTime!, endTime: input.endTime!, trainerId: input.trainerId ?? null, room: input.room || null })
  if (input.trainerId && !(await listTrainers(tx, actor, !!input.isOnline)).some((t) => t.id === input.trainerId)) throw new Error('Pick an active trainer')
  const [b] = await tx.insert(batches).values({ ...input, courseId: null, remark: input.remark || null, days, room: input.room || null, branchId, isOnline: !!input.isOnline }).returning()
  if (b.isOnline && b.trainerId) await lendTrainer(tx, actor, b.id, b.trainerId)
  await audit(tx, actor, { action: 'create', entity: 'batch', entityId: b.id, after: input })
  return b
}

export type BatchEdit = { id: string; name: string; departmentId: string; courseId: string | null; remark: string | null; timing: string | null; startDate: string | null; capacity: number | null; days: number[] | null; startTime: string | null; endTime: string | null; room: string | null; isActive: boolean; isOnline: boolean }

/** A batch as the edit form shows it. */
export async function batchForEdit(tx: Tx, actor: Actor, id: string): Promise<BatchEdit> {
  assertCan(actor, 'update', 'batch')
  const [b] = await tx.select().from(batches).where(eq(batches.id, uuid.parse(id)))
  if (!b || b.deletedAt) throw new Error('Batch not found')
  return { id: b.id, name: b.name, departmentId: b.departmentId, courseId: b.courseId, remark: b.remark, timing: b.timing, startDate: b.startDate, capacity: b.capacity, days: b.days, startTime: b.startTime?.slice(0, 5) ?? null, endTime: b.endTime?.slice(0, 5) ?? null, room: b.room, isActive: b.isActive, isOnline: b.isOnline }
}

/** Batches → Edit batches: its name, department and course, class days and times, room, start date, capacity, running or closed (the trainer has its own tick). */
export async function updateBatch(tx: Tx, actor: Actor, id: string, raw: CreateBatchInput & { isActive?: boolean; isOnline?: boolean }) {
  assertCan(actor, 'update', 'batch')
  const before = await batchForEdit(tx, actor, id)
  const { trainerId: _ignored, ...input } = createBatchInput.parse(raw)
  const isActive = raw.isActive ?? before.isActive
  const days = input.days?.length ? [...new Set(input.days)].sort() : null
  const [cur] = await tx.select({ trainerId: batches.trainerId }).from(batches).where(eq(batches.id, before.id))
  if (days && isActive) await assertNoClash(tx, { days, startTime: input.startTime!, endTime: input.endTime!, trainerId: cur?.trainerId ?? null, room: input.room || null, exceptBatch: before.id })
  const [dup] = await tx.select({ id: batches.id }).from(batches).where(and(eq(batches.name, input.name), sql`${batches.id} <> ${before.id}`, sql`${batches.branchId} = (select branch_id from batches where id = ${before.id})`, isNull(batches.deletedAt)))
  if (dup) throw new Error('Another batch of this branch already has this name')
  const isOnline = raw.isOnline ?? before.isOnline
  if (before.isOnline || isOnline) await assertRunsOnline(tx, actor, (await tx.select({ b: batches.branchId }).from(batches).where(eq(batches.id, before.id)))[0]?.b)
  const after = { name: input.name, departmentId: input.departmentId, courseId: null, remark: input.remark || null, timing: input.timing ?? null, startDate: input.startDate ?? null, capacity: input.capacity ?? null, days, startTime: input.startTime ?? null, endTime: input.endTime ?? null, room: input.room || null, isActive, isOnline }
  await tx.update(batches).set(after).where(eq(batches.id, before.id))
  await audit(tx, actor, { action: 'update', entity: 'batch', entityId: before.id, before, after })
}

/**
 * A trainer may teach several batches at the same time (e.g. 9-11 a batch of one course and one of another course,
 * in the same lab): that is not a clash. A room is: two active batches of different trainers cannot use the same
 * room on the same day at overlapping times (batches of the same trainer may share their room).
 */
async function assertNoClash(tx: Tx, s: { days: number[]; startTime: string; endTime: string; trainerId: string | null; room: string | null; exceptBatch?: string }) {
  if (!s.room) return
  const res = await tx.execute<{ name: string }>(sql`
    select b.name from batches b
    where b.is_active and b.days && ${`{${s.days.join(',')}}`}::int[] and b.id <> ${s.exceptBatch ?? '00000000-0000-0000-0000-000000000000'}::uuid
      and b.start_time < ${s.endTime}::time and ${s.startTime}::time < b.end_time
      and lower(b.room) = lower(${s.room}::text)
      and (${s.trainerId}::uuid is null or b.trainer_id is distinct from ${s.trainerId}::uuid)
    limit 1`)
  const c = res.rows[0]
  if (c) throw new Error(`Room ${s.room} is already used by "${c.name}" at that time`)
}

/** Puts a student in a batch (with its trainer): the academic manager / branch, or the counselor who admitted them. */
/** joinedOn: the day the student joins this batch (default today, India time); shown on the batch's student list. */
export async function addBatchMember(tx: Tx, actor: Actor, batchId: string, registrationId: string, joinedOn?: string | null) {
  const joinDay = joinedOn ? isoDate.parse(joinedOn) : todayIST()
  const counselor = !can(actor, 'members', 'batch') && can(actor, 'update', 'registration')
  if (!counselor) assertCan(actor, 'members', 'batch')
  const b = counselor
    ? (await tx.select().from(batches).where(eq(batches.id, uuid.parse(batchId))))[0] ?? (() => { throw new Error('Batch not found') })()
    : await assertBatchAccess(tx, actor, batchId)
  const [reg] = await tx.select().from(registrations).where(eq(registrations.id, registrationId))
  if (!reg) throw new Error('Registration not found')
  if (reg.status !== 'active') throw new Error('Only active registrations can join a batch')
  // an online batch, or an online student: the Online Academic Manager's (or the branch's own while none covers it)
  if (b.isOnline) await assertRunsOnline(tx, actor, b.branchId)
  if (await isOnlineStudent(tx, reg.id)) await assertRunsOnline(tx, actor, reg.branchId)
  if (counselor && reg.createdBy !== actor.userId) throw new Error('Only the counselor who admitted this student (or the academic manager) can put them in a batch')
  // the student's class time must fit the batch's hours (one inside the other); a longer class can sit in two batches
  const fit = fitsBatch({ start: reg.classStartTime, minutes: reg.classMinutesPerDay }, { start: b.startTime ? String(b.startTime) : null, end: b.endTime ? String(b.endTime) : null })
  if (!fit.ok) throw new Error(`${fit.reason}. Change the student's class time (Registration → Edit) or pick a batch at that time.`)
  if (b.capacity) {
    const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(batchMembers).where(eq(batchMembers.batchId, batchId))
    if (n >= b.capacity) throw new Error('Batch is full')
  }
  const startOn = reg.joiningDate ?? reg.enrollmentDate
  if (startOn && joinDay < String(startOn)) throw new Error(`The batch join date cannot be before the student's course joining date (${String(startOn)})`)
  const at = joinDay === todayIST() ? new Date() : new Date(`${joinDay}T00:00:00+05:30`)
  await tx.insert(batchMembers).values({ batchId, registrationId, branchId: b.branchId, joinedAt: at }).onConflictDoNothing()
  await audit(tx, actor, { action: 'add_member', entity: 'batch', entityId: batchId, after: { registrationId, joinedOn: joinDay } })
}

export type BatchCandidate = {
  registrationId: string; regNo: string; name: string; course: string | null; sameCourse: boolean; classTime: string | null
  /** the other batches the student is in now (none: waiting for a batch) */
  batches: string[]
  /** the student's class time does not fit this batch's hours: why (they cannot be added) */
  noFit: string | null
}

/**
 * "Add many" on a batch: the active students who could join it (not in it yet), the batch's course first and those in
 * no batch next. Same students as the Add a student search (the branch's own; online students for whoever runs online).
 */
export async function batchCandidates(tx: Tx, actor: Actor, batchId: string): Promise<BatchCandidate[]> {
  if (!can(actor, 'members', 'batch')) assertCan(actor, 'update', 'registration')
  const [b] = await tx.select().from(batches).where(eq(batches.id, uuid.parse(batchId)))
  if (!b) throw new Error('Batch not found')
  const rows = (await tx.execute<{ id: string; reg_no: string; name: string; course: string | null; course_id: string | null; start: string | null; minutes: number | null; batches: string[] }>(sql`
    select r.id, r.reg_no, trim(p.first_name || ' ' || coalesce(p.last_name, '')) as name, coalesce(co.title, r.custom_course_title, d.name) as course, r.course_id,
      r.class_start_time as start, r.class_minutes_per_day as minutes,
      array(select bt.name from batch_members bm join batches bt on bt.id = bm.batch_id where bm.registration_id = r.id and bt.deleted_at is null order by bt.name) as batches
    from registrations r join persons p on p.id = r.person_id left join courses co on co.id = r.course_id left join departments d on d.id = r.department_id
    where r.status = 'active' and p.deleted_at is null
      and (app_branch() is null or r.branch_id = app_branch() or (app_batch_online() and r.id in (select app_online_students())))
      and not exists (select 1 from batch_members bm where bm.batch_id = ${b.id} and bm.registration_id = r.id)
    order by (r.course_id is not distinct from ${b.courseId}::uuid) desc, r.created_at desc
    limit 500`)).rows
  const window = { start: b.startTime ? String(b.startTime) : null, end: b.endTime ? String(b.endTime) : null }
  return rows.map((r) => {
    const fit = fitsBatch({ start: r.start, minutes: r.minutes }, window)
    return {
      registrationId: r.id, regNo: r.reg_no, name: r.name, course: r.course, sameCourse: !!b.courseId && r.course_id === b.courseId,
      classTime: r.start ? classWindowText(r.start, r.minutes) : null, batches: r.batches, noFit: fit.ok ? null : fit.reason,
    }
  })
}

/** Changes (or removes) the trainer of a batch of this branch: the academic manager / branch. */
export async function setBatchTrainer(tx: Tx, actor: Actor, batchId: string, trainerId: string | null) {
  assertCan(actor, 'trainer', 'batch')
  const b = await assertBatchAccess(tx, actor, uuid.parse(batchId))
  if (b.isOnline) await assertRunsOnline(tx, actor, b.branchId)
  const id = trainerId ? uuid.parse(trainerId) : null
  if (id && !(await listTrainers(tx, actor, b.isOnline)).some((t) => t.id === id)) throw new Error('Pick an active trainer')
  // a trainer may teach several batches at the same time: no clash check on the trainer
  await tx.update(batches).set({ trainerId: id }).where(eq(batches.id, b.id))
  if (b.isOnline && id) await lendTrainer(tx, actor, b.id, id)
  await audit(tx, actor, { action: 'set_trainer', entity: 'batch', entityId: b.id, before: { trainerId: b.trainerId }, after: { trainerId: id } })
}

/** Takes a student out of a batch (their attendance and marks stay on record). */
export async function removeBatchMember(tx: Tx, actor: Actor, batchId: string, registrationId: string) {
  assertCan(actor, 'members', 'batch')
  const b = await assertBatchAccess(tx, actor, uuid.parse(batchId))
  if (b.isOnline) await assertRunsOnline(tx, actor, b.branchId)
  await tx.delete(batchMembers).where(and(eq(batchMembers.batchId, b.id), eq(batchMembers.registrationId, uuid.parse(registrationId))))
  await audit(tx, actor, { action: 'remove_member', entity: 'batch', entityId: b.id, before: { registrationId } })
}

export async function createSession(tx: Tx, actor: Actor, input: { batchId: string; sessionDate: string; topic?: string | null }) {
  assertCan(actor, 'create', 'attendance')
  const b = await assertBatchAccess(tx, actor, uuid.parse(input.batchId))
  const [s] = await tx
    .insert(classSessions)
    .values({ batchId: b.id, branchId: b.branchId, sessionDate: isoDate.parse(input.sessionDate), topic: input.topic ?? null, createdBy: actor.userId })
    .onConflictDoUpdate({ target: [classSessions.batchId, classSessions.sessionDate], set: { topic: input.topic ?? null } })
    .returning()
  return s
}

/** A student's mark for a class: present, absent, or on leave (leave: true, present false; the day is not held against them). */
export type AttendanceMark = { registrationId: string; present: boolean; leave?: boolean }

/** byImport: Bulk Upload of old attendance (its own tick, attendance:import) is not held to the trainer-only rule. */
export async function markAttendance(tx: Tx, actor: Actor, sessionId: string, marks: AttendanceMark[], opts: { byImport?: boolean } = {}) {
  assertCan(actor, 'create', 'attendance')
  if (!marks.length) return
  const [s] = await tx.select().from(classSessions).where(eq(classSessions.id, sessionId))
  if (!s) throw new Error('Session not found')
  // attendance is for a class that has happened: marking days ahead would lift attendance % (and certificate eligibility)
  if (String(s.sessionDate) > todayIST()) throw new Error('Attendance can be marked only for today or an earlier day')
  const b = await assertBatchAccess(tx, actor, s.batchId, String(s.sessionDate))
  if (!opts.byImport) await assertMarksBatch(tx, actor, b, String(s.sessionDate))
  const off = await holidayOf(tx, s.batchId, String(s.sessionDate))
  if (off) throw new Error(`${String(s.sessionDate)} is a holiday (${off.remark}): no attendance is marked on it`)
  marks = marks.map((m) => ({ registrationId: m.registrationId, present: !!m.present && !m.leave, leave: !!m.leave }))
  const ids = marks.map((m) => m.registrationId)
  const members = await tx.select({ id: batchMembers.registrationId }).from(batchMembers).where(and(eq(batchMembers.batchId, s.batchId), inArray(batchMembers.registrationId, ids)))
  if (members.length !== new Set(ids).size) throw new Error('Attendance can only be marked for members of this batch')
  // attendance counts from the student's joining date: a class before they joined is not theirs (skipped)
  const notYet = new Set((await tx.execute<{ id: string }>(sql`
    select r.id from registrations r where r.id in (${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)})
      and coalesce(r.joining_date, r.enrollment_date) > ${String(s.sessionDate)}::date`)).rows.map((r) => r.id))
  marks = marks.filter((m) => !notYet.has(m.registrationId))
  if (!marks.length) return
  // changing a mark already given on an earlier day needs its own tick (Attendance → Change); the same day it can be corrected
  if (String(s.sessionDate) < todayIST() && !can(actor, 'update', 'attendance')) {
    const before = await tx.select({ id: attendance.registrationId, present: attendance.present, leave: attendance.onLeave }).from(attendance).where(eq(attendance.sessionId, sessionId))
    if (marks.some((m) => before.some((b) => b.id === m.registrationId && (b.present !== m.present || b.leave !== !!m.leave))))
      throw new Error('Attendance of an earlier day is already marked: changing it needs the “Change attendance” permission (ask the academic manager)')
  }
  for (const m of marks) {
    await tx
      .insert(attendance)
      .values({ sessionId, registrationId: m.registrationId, branchId: s.branchId, present: m.present, onLeave: !!m.leave, markedBy: actor.userId })
      .onConflictDoUpdate({ target: [attendance.sessionId, attendance.registrationId], set: { present: m.present, onLeave: !!m.leave, markedBy: actor.userId } })
  }
  await audit(tx, actor, { action: 'mark_attendance', entity: 'class_session', entityId: sessionId, after: { count: marks.length } })
}

export async function addAssessment(
  tx: Tx,
  actor: Actor,
  input: { registrationId: string; kind: 'assignment' | 'test' | 'capstone'; title: string; tools?: string | null; score?: number | null; maxScore?: number | null },
) {
  assertCan(actor, 'create', 'assessment')
  if (!input.title?.trim()) throw new Error('A title is required')
  if (input.kind !== 'capstone') {
    const { score, maxScore } = input
    if (score == null || maxScore == null) throw new Error('Score and maximum score are required')
    if (!Number.isInteger(score) || !Number.isInteger(maxScore) || maxScore <= 0 || score < 0 || score > maxScore) throw new Error('Score must be between 0 and the maximum score')
  }
  const [reg] = await tx.select().from(registrations).where(eq(registrations.id, input.registrationId))
  if (!reg) throw new Error('Registration not found')
  if (!everyBatch(actor)) { // without "Every batch" (a trainer) only their own batches' students are graded
    const mine = await tx.execute<{ n: number }>(sql`select count(*)::int as n from batch_members m join batches b on b.id = m.batch_id where m.registration_id = ${reg.id} and b.trainer_id = ${actor.userId}`)
    if (!mine.rows[0].n) throw new Error('Forbidden: this student is not in your batch')
  }
  const [a] = await tx.insert(assessments).values({ ...input, branchId: reg.branchId, createdBy: actor.userId }).returning()
  return a
}

// ---- The capstone project: the student names it in the portal, the trainer checks it and approves (third certificate
// gate). The approved title and tools are what the project certificate prints.
const projectTitle = z.string().transform((t) => t.trim().replace(/\s+/g, ' '))
  .pipe(z.string().min(3, 'Enter the project title').max(120, 'Keep the project title under 120 characters'))
  .refine((t) => t.toLowerCase() !== PROJECT_PLACEHOLDER.toLowerCase(), 'Enter the real name of the project')
const projectTools = z.string().trim().max(300, 'Keep the tools under 300 characters').optional().nullable()
  .transform((t) => (t ? t.split(/[,\n]/).map((x) => x.trim()).filter(Boolean).join(', ') || null : null))
export const projectInput = z.object({ title: projectTitle, tools: projectTools })
export type ProjectInput = z.input<typeof projectInput>

/**
 * A student names their own capstone project (portal). Until the trainer approves it they may change it; after that it
 * is fixed. The database shows a student only their own registrations, so another student's cannot be reached.
 */
export async function submitMyProject(tx: Tx, actor: Actor, registrationId: string, raw: ProjectInput) {
  if (actor.role !== 'student' || !actor.personId) throw new Error('Forbidden: student portal')
  const input = projectInput.parse(raw)
  const [reg] = await tx.select({ id: registrations.id, branchId: registrations.branchId, personId: registrations.personId }).from(registrations).where(eq(registrations.id, uuid.parse(registrationId)))
  if (!reg || reg.personId !== actor.personId) throw new Error('Registration not found')
  const [cur] = await tx.select().from(assessments).where(and(eq(assessments.registrationId, reg.id), eq(assessments.kind, 'capstone'))).orderBy(sql`${assessments.createdAt} desc`).limit(1)
  if (cur?.approvedAt) throw new Error('Your project is already approved by your trainer. Ask your trainer to change it.')
  const [a] = cur
    ? await tx.update(assessments).set({ title: input.title, tools: input.tools }).where(eq(assessments.id, cur.id)).returning()
    : await tx.insert(assessments).values({ branchId: reg.branchId, registrationId: reg.id, kind: 'capstone', title: input.title, tools: input.tools, createdBy: actor.userId }).returning()
  await audit(tx, actor, { action: cur ? 'update' : 'create', entity: 'assessment', entityId: a.id, after: input })
  return a
}

/** Trainer sign-off on the capstone project (third certificate gate), with the title and tools as checked (and corrected). */
export async function approveCapstone(tx: Tx, actor: Actor, assessmentId: string, checked?: ProjectInput) {
  assertCan(actor, 'approve', 'assessment')
  const [a] = await tx.select().from(assessments).where(eq(assessments.id, assessmentId)).for('update')
  if (!a) throw new Error('Assessment not found')
  // a trainer signs off only their own batches' students (unless "Every batch")
  if (!everyBatch(actor)) {
    const [mine] = (await tx.execute(sql`select 1 from batch_members m join batches b on b.id = m.batch_id where m.registration_id = ${a.registrationId} and b.trainer_id = ${actor.userId} limit 1`)).rows
    if (!mine) throw new Error('Forbidden: this student is not in your batch')
  }
  if (a.kind !== 'capstone') throw new Error('Only a capstone project can be approved')
  if (a.approvedAt) return a
  // the certificate prints the title: one is needed, and not the placeholder
  const input = projectInput.parse(checked ?? { title: a.title, tools: a.tools })
  const [u] = await tx.update(assessments).set({ title: input.title, tools: input.tools, approvedBy: actor.userId, approvedAt: new Date() }).where(eq(assessments.id, a.id)).returning()
  await audit(tx, actor, { action: 'approve_capstone', entity: 'assessment', entityId: a.id, before: { title: a.title, tools: a.tools }, after: input })
  return u
}

/** scope: mine = batches this person teaches (My Classes); others = the rest of the branch (Class Management, "Every batch"). */
export async function listBatches(tx: Tx, actor: Actor, scope: 'mine' | 'others' | 'all' = 'all') {
  if (!can(actor, 'read', 'batch') && !can(actor, 'read', 'teaching')) throw new Error('Forbidden: read batch') // a trainer sees their own batches
  const online = can(actor, 'online', 'batch')
  const res = await tx.execute<{ id: string; name: string; department: string; course: string | null; trainer: string | null; timing: string | null; capacity: number | null; members: number; trainer_id: string | null; other_branch: string | null; trainer_label: string | null; is_online: boolean; branch_name: string | null
    start_time: string | null; end_time: string | null; days: number[] | null; start_date: string | null; room: string | null; remark: string | null; class_today: boolean; marked_today: boolean; last_class: string | null }>(sql`
    select b.id, b.name, d.name as department, null::text as course, b.remark, u.name as trainer, b.trainer_id, b.timing, b.capacity, b.is_online,
      to_char(b.start_time, 'HH24:MI') as start_time, to_char(b.end_time, 'HH24:MI') as end_time, b.days, b.start_date::text as start_date, b.room,
      -- today (India time): does the batch meet, and has its attendance been marked
      (extract(isodow from ${todayIST()}::date)::int = any(coalesce(b.days, '{}'))) as class_today,
      exists (select 1 from class_sessions s join attendance a on a.session_id = s.id where s.batch_id = b.id and s.session_date = ${todayIST()}::date) as marked_today,
      (select max(s.session_date)::text from class_sessions s where s.batch_id = b.id and exists (select 1 from attendance a where a.session_id = s.id)) as last_class,
      (select count(*)::int from batch_members m where m.batch_id = b.id) as members,
      -- a batch of another branch that this trainer took on, and a trainer of another branch on this branch's batch
      case when b.branch_id is distinct from coalesce(app_branch(), b.branch_id) then tr.branch_label end as other_branch, tr.trainer_label,
      case when b.is_online and b.branch_id is distinct from app_branch() then (select br.name from branches br where br.id = b.branch_id) end as branch_name
    from batches b join departments d on d.id = b.department_id
    left join courses c on c.id = b.course_id left join users u on u.id = b.trainer_id
    left join lateral (select x.branch_label, x.trainer_label from trainer_requests x where x.batch_id = b.id and x.trainer_id = b.trainer_id and x.status = 'accepted' order by x.decided_at desc limit 1) tr on true
    where b.is_active order by b.created_at desc, b.id`)
  const all = res.rows.map((r) => ({ id: r.id, name: r.name, department: r.department, course: r.course, remark: r.remark, trainer: r.trainer_label ?? r.trainer, trainerId: r.trainer_id, timing: r.timing, capacity: r.capacity, members: r.members, otherBranch: r.other_branch ?? r.branch_name,
    /** not this user's to change: a batch of another branch (taken on by its trainer), or another branch's online batch for someone who doesn't run online batches */
    foreign: !!r.other_branch || (!!r.branch_name && !online), isOnline: r.is_online, standIn: undefined as string[] | undefined,
    startTime: r.start_time, endTime: r.end_time, days: r.days, startDate: r.start_date, room: r.room, classToday: !!r.class_today, markedToday: !!r.marked_today, lastClass: r.last_class }))
  // the trainer's name, also when the database hides that login from this person (a trainer of another branch, or a
  // manager with no branch of their own, like the Online Academic Manager): names only, of the batches already listed
  const nameless = [...new Set(all.filter((b) => b.trainerId && !b.trainer).map((b) => b.trainerId!))]
  if (nameless.length) {
    const names = new Map((await withBranchReach(tx, () => tx.execute<{ id: string; name: string }>(sql`
      select id, name from users where id = any(${`{${nameless.join(',')}}`}::uuid[])`))).rows.map((u) => [u.id, u.name]))
    for (const b of all) if (b.trainerId && !b.trainer) b.trainer = names.get(b.trainerId) ?? null
  }
  if (scope === 'mine' || !everyBatch(actor) || onlineOnly(actor)) {
    // the Online Academic Manager runs the online batches only: theirs, the online ones, never the branch's classroom ones
    // and the classes they take in place of another trainer (a stand-in), from yesterday on
    const standIn = await myStandIns(tx, actor)
    const mine = all.filter((b) => b.trainerId === actor.userId || standIn.has(b.id)).map((b) => ({ ...b, standIn: b.trainerId === actor.userId ? undefined : standIn.get(b.id) }))
    // a trainer with online permission also sees online batches they don't teach (for browsing)
    if (online && scope !== 'mine') {
      const others = all.filter((b) => b.isOnline && b.trainerId !== actor.userId && !standIn.has(b.id))
      return scope === 'others' ? others : [...mine, ...others]
    }
    return mine
  }
  // "Every batch" manager: scope 'others' = everything except their own teaching
  if (scope === 'others') return all.filter((b) => b.trainerId !== actor.userId)
  return all
}

export type RosterRow = { /** the day the student was put in this batch (India time) */ batchJoinedOn: string; registrationId: string; regNo: string; name: string; pct: number; avgScore: number | null; graded: number; present: boolean | null
  /** on leave the day asked for (present is then false) */
  leave: boolean; capstoneId: string | null; capstoneApproved: boolean
  /** attendance counts from this day (joining date, else registration date) */
  joinedOn: string
  /** the student had not joined yet on the day asked for: no attendance for them that day */
  notJoined: boolean
  /** the student's own course (may differ from the batch's) */
  course: string | null
  /** attendance over the whole course (modules/academics/course-attendance.ts): from the joining date to the course end
   * (or today), every class day of their batches; pct = present / class days, so a day not marked counts as not present */
  classDays: number; presentDays: number; markedDays: number
  /** the project's title and tools as the student (or trainer) gave them */
  capstoneTitle: string | null; capstoneTools: string | null
  /** the student's daily class (start 'HH:MM', minutes), how many of those minutes this batch holds, and their other batches */
  classStart: string | null; classMinutes: number | null; minutesHere: number; timeProblem: string | null
  otherBatches: { name: string; start: string | null; end: string | null }[]
  /** minutes of the student's daily class that none of their batches holds (0 when the times are unknown) */
  uncovered: number }

/** Roster of a batch, with the given day's attendance (if a session exists) and capstone state. */
export async function batchRoster(tx: Tx, actor: Actor, batchId: string, date?: string): Promise<{ sessionId: string | null; rows: RosterRow[]; day: ClassDayInfo | null }> {
  if (!can(actor, 'read', 'batch') && !can(actor, 'read', 'teaching')) throw new Error('Forbidden: read batch')
  const d = date ? isoDate.parse(date) : null
  await assertBatchAccess(tx, actor, batchId, d ?? undefined) // a trainer: their own batches' rosters only (or the day they stand in)
  const [session] = d ? await tx.select().from(classSessions).where(and(eq(classSessions.batchId, batchId), eq(classSessions.sessionDate, d))) : []
  const res = await tx.execute<{ batch_joined_on: string; registration_id: string; reg_no: string; name: string; avg_score: number | null; graded: number; present: boolean | null; leave: boolean; capstone_id: string | null; capstone_approved: boolean | null; capstone_title: string | null; capstone_tools: string | null; joined_on: string; course: string | null
    class_start: string | null; class_minutes: number | null; other_batches: { name: string; start: string | null; end: string | null }[] | null }>(sql`
    select m.registration_id, (m.joined_at at time zone 'Asia/Kolkata')::date::text as batch_joined_on, r.reg_no, trim(p.first_name || ' ' || coalesce(p.last_name, '')) as name, sc.avg_score, coalesce(sc.graded, 0) as graded,
      coalesce(r.joining_date, r.enrollment_date)::text as joined_on, (select c.title from courses c where c.id = r.course_id) as course,
      r.class_start_time as class_start, r.class_minutes_per_day as class_minutes,
      (select json_agg(json_build_object('name', b2.name, 'start', to_char(b2.start_time, 'HH24:MI'), 'end', to_char(b2.end_time, 'HH24:MI')) order by b2.start_time)
        from batch_members m2 join batches b2 on b2.id = m2.batch_id where m2.registration_id = r.id and m2.batch_id <> ${batchId}::uuid and b2.is_active) as other_batches,
      (select t.present from attendance t where t.session_id = ${session?.id ?? null}::uuid and t.registration_id = r.id) as present,
      coalesce((select t.on_leave from attendance t where t.session_id = ${session?.id ?? null}::uuid and t.registration_id = r.id), false) as leave,
      cap.id as capstone_id, (cap.approved_at is not null) as capstone_approved, cap.title as capstone_title, cap.tools as capstone_tools
    from batch_members m join registrations r on r.id = m.registration_id join persons p on p.id = r.person_id
    left join lateral (select round(100.0 * avg(g.score::numeric / g.max_score))::int as avg_score, count(*)::int as graded from assessments g where g.registration_id = r.id and g.kind <> 'capstone' and g.max_score > 0) sc on true
    left join lateral (select x.id, x.approved_at, x.title, x.tools from assessments x where x.registration_id = r.id and x.kind = 'capstone' order by x.created_at desc limit 1) cap on true
    where m.batch_id = ${batchId} order by name`)
  const att = await courseAttendance(tx, res.rows.map((r) => r.registration_id))
  const none = { classDays: 0, presentDays: 0, markedDays: 0, pct: 0 }
  const [bt] = (await tx.execute<{ start: string | null; end: string | null }>(sql`select to_char(start_time, 'HH24:MI') as start, to_char(end_time, 'HH24:MI') as end from batches where id = ${batchId}`)).rows
  const times = (r: (typeof res.rows)[number]) => {
    const st = { start: r.class_start, minutes: r.class_minutes }
    const here = fitsBatch(st, { start: bt?.start ?? null, end: bt?.end ?? null })
    const others = r.other_batches ?? []
    const held = here.overlap + others.reduce((n, o) => n + fitsBatch(st, o).overlap, 0)
    return { classStart: r.class_start, classMinutes: r.class_minutes, minutesHere: here.overlap, timeProblem: here.ok ? null : here.reason, otherBatches: others,
      uncovered: r.class_start && r.class_minutes && bt?.start ? Math.max(0, r.class_minutes - held) : 0 }
  }
  return {
    sessionId: session?.id ?? null,
    day: d ? await classDayInfo(tx, batchId, d) : null,
    rows: res.rows.map((r) => ({ batchJoinedOn: r.batch_joined_on, registrationId: r.registration_id, regNo: r.reg_no, name: r.name,
      ...(({ classDays, presentDays, markedDays, pct }) => ({ classDays, presentDays, markedDays, pct }))(att.get(r.registration_id) ?? none), avgScore: r.avg_score, graded: r.graded, present: r.present, leave: !!r.leave, capstoneId: r.capstone_id, capstoneApproved: !!r.capstone_approved, capstoneTitle: r.capstone_title, capstoneTools: r.capstone_tools, joinedOn: r.joined_on, notJoined: !!d && r.joined_on > d, course: r.course, ...times(r) })),
  }
}

/** Who runs online batches (the Online Academic Manager, head office): they pick a trainer of any branch for them. */
const anyTrainer = (actor?: Actor) => !!actor && (actor.role === 'super_admin' || can(actor, 'online', 'batch'))

/**
 * The trainers to choose from: the branch's own. For an online batch, whoever runs online batches gets the trainers
 * of every branch (names and branch only), and the one picked is lent to the batch (lendTrainer).
 */
export async function listTrainers(tx: Tx, actor?: Actor, online = true) {
  const every = online && anyTrainer(actor)
  const q = () => tx.execute<{ id: string; name: string }>(sql`
    -- trainers: whoever holds a role with "teaching:read" (the Trainer role, or any role head office gives it to)
    select u.id, case when ${every} and u.branch_id is distinct from app_branch() then u.name || ' · ' || coalesce(br.name, 'Head office') else u.name end as name
    from users u left join branches br on br.id = u.branch_id
    where exists (select 1 from user_roles ur join roles ro on ro.key = ur.role where ur.user_id = u.id and 'teaching:read' = any(ro.permissions)) and u.is_active and u.deleted_at is null order by u.name`)
  return (every ? await withBranchReach(tx, q) : await q()).rows
}

/**
 * An online batch given a trainer of another branch: recorded as an accepted trainer request (as if they had been
 * asked and said yes), which is what lets that trainer see the batch, its students and mark their attendance.
 * Runs with head office's reach: the request belongs to the batch's branch. Only after setBatchTrainer / createBatch
 * have checked the ticks and the trainer.
 */
async function lendTrainer(tx: Tx, actor: Actor, batchId: string, trainerId: string) {
  await withBranchReach(tx, async () => {
    const [x] = (await tx.execute<{ branch_id: string; branch: string; name: string; course: string | null; members: number; t_branch: string | null; t_label: string }>(sql`
      select b.branch_id, br.name as branch, b.name, coalesce(c.title, d.name) as course,
        (select count(*)::int from batch_members m where m.batch_id = b.id) as members,
        u.branch_id as t_branch, u.name || ' · ' || coalesce(ub.name, 'Head office') as t_label
      from batches b join branches br on br.id = b.branch_id join departments d on d.id = b.department_id left join courses c on c.id = b.course_id
      join users u on u.id = ${trainerId}::uuid left join branches ub on ub.id = u.branch_id
      where b.id = ${batchId}::uuid`)).rows
    if (!x || x.t_branch === x.branch_id) return // their own branch's trainer: nothing to lend
    await tx.execute(sql`update trainer_requests set status = 'cancelled', decided_by = ${actor.userId}, decided_at = now() where batch_id = ${batchId}::uuid and status = 'pending'`)
    const [has] = (await tx.execute(sql`select 1 from trainer_requests where batch_id = ${batchId}::uuid and trainer_id = ${trainerId}::uuid and status = 'accepted'`)).rows
    if (has) return
    const label = `${x.name} — ${x.course ?? ''} · ${x.members} student${x.members === 1 ? '' : 's'}`
    await tx.execute(sql`
      insert into trainer_requests (batch_id, branch_id, trainer_id, trainer_label, branch_label, batch_label, note, status, requested_by, decided_by, decided_at)
      values (${batchId}::uuid, ${x.branch_id}, ${trainerId}::uuid, ${x.t_label}, ${x.branch}, ${label}, 'Set by the Online Academic Manager', 'accepted', ${actor.userId}, ${actor.userId}, now())`)
  })
}

// ---- Timetable ------------------------------------------------------------------------------------

export type TimetableEntry = {
  batchId: string; name: string; course: string; trainer: string | null; room: string | null
  days: number[]; start: string | null; end: string | null; timing: string | null; members: number
}

const toEntry = (r: { id: string; name: string; course: string; trainer: string | null; room: string | null; days: number[] | null; start_time: string | null; end_time: string | null; timing: string | null; members: number }): TimetableEntry => ({
  batchId: r.id, name: r.name, course: r.course, trainer: r.trainer, room: r.room, days: r.days ?? [],
  start: r.start_time?.slice(0, 5) ?? null, end: r.end_time?.slice(0, 5) ?? null, timing: r.timing, members: Number(r.members),
})

/** The branch's weekly timetable. A trainer sees only their own batches. */
export async function timetable(tx: Tx, actor: Actor): Promise<TimetableEntry[]> {
  assertCan(actor, 'read', 'batch')
  const own = !everyBatch(actor)
  const res = await tx.execute<Parameters<typeof toEntry>[0]>(sql`
    select b.id, b.name, coalesce(c.title, d.name) as course, u.name as trainer, b.room, b.days, b.start_time::text, b.end_time::text, b.timing,
      (select count(*)::int from batch_members m where m.batch_id = b.id) as members
    from batches b join departments d on d.id = b.department_id left join courses c on c.id = b.course_id left join users u on u.id = b.trainer_id
    where b.is_active and (${!own} or b.trainer_id = ${actor.userId})
    order by b.start_time nulls last, b.name`)
  return res.rows.map(toEntry)
}

/** A student's own classes. No filter here on purpose: RLS only returns batches they belong to. */
export async function myClasses(tx: Tx, actor: Actor): Promise<TimetableEntry[]> {
  if (actor.role !== 'student') throw new Error('Forbidden: student timetable')
  const res = await tx.execute<Parameters<typeof toEntry>[0]>(sql`
    select b.id, b.name, coalesce(c.title, d.name) as course, null as trainer, b.room, b.days, b.start_time::text, b.end_time::text, b.timing, 0 as members
    from batches b join departments d on d.id = b.department_id left join courses c on c.id = b.course_id
    where b.is_active order by b.start_time nulls last, b.name`)
  return res.rows.map(toEntry)
}

export type AttendanceDay = { date: string; present: boolean | null; batch: string; trainer: string | null; topic: string | null; markedBy: string | null
  /** on leave that day (present is false): not held against them */
  leave?: boolean
  /** a holiday of the batch that day (its remark): not a class day */
  holiday?: string | null }
export type StudentAttendance = {
  name: string; regNo: string; month: string
  /** The student's batches (set by the academic manager) and who teaches them. */
  batches: { name: string; trainer: string | null; days: number[] | null; time: string | null }[]
  /** Each class day of the month: marked present / absent by the trainer, or null = a class day not marked yet. */
  days: AttendanceDay[]
  /** the whole course so far (course-attendance.ts): class days from joining to the course end or today */
  total: { sessions: number; present: number; pct: number; marked: number; from: string; to: string }
}

/** One student's attendance in a month (YYYY-MM): every marked session, plus their batches' class days not marked yet. */
export async function studentAttendance(tx: Tx, actor: Actor, registrationId: string, month: string): Promise<StudentAttendance | null> {
  assertCan(actor, 'read', 'attendance')
  const id = uuid.parse(registrationId)
  const m = /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? month : monthIST()
  const [who] = (await tx.execute<{ name: string; reg_no: string; start: string }>(sql`
    select trim(p.first_name || ' ' || coalesce(p.last_name, '')) as name, r.reg_no, coalesce(r.joining_date, r.enrollment_date)::text as start
    from registrations r join persons p on p.id = r.person_id where r.id = ${id}`)).rows
  if (!who) return null
  const bs = (await tx.execute<{ id: string; name: string; trainer: string | null; days: number[] | null; start_time: string | null; end_time: string | null; joined: string; start_date: string | null }>(sql`
    select b.id, b.name, u.name as trainer, b.days, to_char(b.start_time, 'HH24:MI') as start_time, to_char(b.end_time, 'HH24:MI') as end_time,
      m.joined_at::date::text as joined, b.start_date::text as start_date
    from batch_members m join batches b on b.id = m.batch_id left join users u on u.id = b.trainer_id
    where m.registration_id = ${id} order by b.name`)).rows
  const marks = (await tx.execute<{ date: string; present: boolean; leave: boolean; holiday: string | null; batch: string; trainer: string | null; topic: string | null; marked_by: string | null }>(sql`
    select s.session_date::text as date, a.present, a.on_leave as leave, app_class_holiday(s.batch_id, s.session_date) as holiday, b.name as batch,
      coalesce(si.name, u.name) as trainer, s.topic, mb.name as marked_by
    from attendance a join class_sessions s on s.id = a.session_id join batches b on b.id = s.batch_id
    left join users u on u.id = b.trainer_id left join users mb on mb.id = a.marked_by left join users si on si.id = s.stand_in_id
    where a.registration_id = ${id} and s.session_date >= ${who.start}::date and s.session_date >= ${m + '-01'}::date and s.session_date < ${m + '-01'}::date + interval '1 month'
    order by s.session_date`)).rows
  const t = (await courseAttendance(tx, [id])).get(id)
  const days: AttendanceDay[] = marks.map((r) => ({ date: r.date, present: r.holiday ? null : r.present, leave: !r.holiday && r.leave, holiday: r.holiday, batch: r.batch, trainer: r.trainer, topic: r.topic, markedBy: r.marked_by }))
  // class days of the student's batches (up to today) that the trainer has not marked yet
  const today = todayIST()
  const [y, mo] = m.split('-').map(Number)
  const last = new Date(Date.UTC(y, mo, 0)).getUTCDate()
  const monthDays = Array.from({ length: last }, (_, k) => `${m}-${String(k + 1).padStart(2, '0')}`)
  for (const b of bs) {
    if (!b.days?.length) continue
    const off = await holidaysOf(tx, b.id, monthDays.filter((x) => x <= today))
    const from = [who.start, b.joined, b.start_date].filter(Boolean).sort().at(-1)!
    for (let d = 1; d <= last; d++) {
      const iso = `${m}-${String(d).padStart(2, '0')}`
      const wd = ((new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7) + 1 // ISO weekday
      if (iso < from || iso > today || !b.days.includes(wd) || days.some((x) => x.date === iso && x.batch === b.name)) continue
      days.push({ date: iso, present: null, batch: b.name, trainer: b.trainer, topic: null, markedBy: null, holiday: off[iso] ?? null })
    }
  }
  days.sort((a, b) => a.date.localeCompare(b.date))
  return {
    name: who.name, regNo: who.reg_no, month: m,
    batches: bs.map((b) => ({ name: b.name, trainer: b.trainer, days: b.days, time: b.start_time && b.end_time ? `${b.start_time}–${b.end_time}` : null })),
    days, total: { sessions: t?.classDays ?? 0, present: t?.presentDays ?? 0, pct: t?.pct ?? 0, marked: t?.markedDays ?? 0, from: t?.from ?? who.start, to: t?.to ?? todayIST() },
  }
}
