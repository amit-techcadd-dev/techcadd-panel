// Batches, sessions, attendance and assessments. Attendance % itself lives only in v_attendance_pct (P6).
import { and, eq, inArray, sql } from 'drizzle-orm'
import { z } from 'zod'
import { audit } from '@/lib/audit'
import { assertCan, can } from '@/lib/auth/permissions'
import { assessments, attendance, batchMembers, batches, classSessions, registrations } from '@/lib/db/schema'
import type { Actor, Tx } from '@/lib/db/withTenant'

const uuid = z.string().uuid()
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const optText = z.string().trim().max(300).optional().nullable()

export const createBatchInput = z.object({
  name: z.string().trim().min(2).max(80),
  departmentId: uuid,
  courseId: uuid.optional().nullable(),
  trainerId: uuid.optional().nullable(),
  timing: optText,
  startDate: isoDate.optional().nullable(),
  capacity: z.number().int().positive().optional().nullable(),
})
export type CreateBatchInput = z.infer<typeof createBatchInput>

const needBranch = (a: Actor) => {
  if (!a.branchId) throw new Error('Choose a branch first (super admin must act inside a branch)')
  return a.branchId
}

/** A trainer may only work on their own batches; managers may work on any in the branch. */
async function assertBatchAccess(tx: Tx, actor: Actor, batchId: string) {
  const [b] = await tx.select().from(batches).where(eq(batches.id, batchId))
  if (!b) throw new Error('Batch not found')
  if (actor.role === 'trainer' && b.trainerId !== actor.userId) throw new Error('Forbidden: this is not your batch')
  return b
}

export async function createBatch(tx: Tx, actor: Actor, raw: CreateBatchInput) {
  assertCan(actor.role, 'create', 'batch')
  const input = createBatchInput.parse(raw)
  const [b] = await tx.insert(batches).values({ ...input, branchId: needBranch(actor) }).returning()
  await audit(tx, actor, { action: 'create', entity: 'batch', entityId: b.id, after: input })
  return b
}

export async function addBatchMember(tx: Tx, actor: Actor, batchId: string, registrationId: string) {
  assertCan(actor.role, 'update', 'batch')
  const b = await assertBatchAccess(tx, actor, batchId)
  const [reg] = await tx.select().from(registrations).where(eq(registrations.id, registrationId))
  if (!reg) throw new Error('Registration not found')
  if (reg.status !== 'active') throw new Error('Only active registrations can join a batch')
  if (b.capacity) {
    const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(batchMembers).where(eq(batchMembers.batchId, batchId))
    if (n >= b.capacity) throw new Error('Batch is full')
  }
  await tx.insert(batchMembers).values({ batchId, registrationId, branchId: b.branchId }).onConflictDoNothing()
  await audit(tx, actor, { action: 'add_member', entity: 'batch', entityId: batchId, after: { registrationId } })
}

export async function createSession(tx: Tx, actor: Actor, input: { batchId: string; sessionDate: string; topic?: string | null }) {
  assertCan(actor.role, 'create', 'attendance')
  const b = await assertBatchAccess(tx, actor, uuid.parse(input.batchId))
  const [s] = await tx
    .insert(classSessions)
    .values({ batchId: b.id, branchId: b.branchId, sessionDate: isoDate.parse(input.sessionDate), topic: input.topic ?? null, createdBy: actor.userId })
    .onConflictDoUpdate({ target: [classSessions.batchId, classSessions.sessionDate], set: { topic: input.topic ?? null } })
    .returning()
  return s
}

export async function markAttendance(tx: Tx, actor: Actor, sessionId: string, marks: { registrationId: string; present: boolean }[]) {
  assertCan(actor.role, 'create', 'attendance')
  const [s] = await tx.select().from(classSessions).where(eq(classSessions.id, sessionId))
  if (!s) throw new Error('Session not found')
  await assertBatchAccess(tx, actor, s.batchId)
  const ids = marks.map((m) => m.registrationId)
  const members = await tx.select({ id: batchMembers.registrationId }).from(batchMembers).where(and(eq(batchMembers.batchId, s.batchId), inArray(batchMembers.registrationId, ids)))
  if (members.length !== new Set(ids).size) throw new Error('Attendance can only be marked for members of this batch')
  for (const m of marks) {
    await tx
      .insert(attendance)
      .values({ sessionId, registrationId: m.registrationId, branchId: s.branchId, present: m.present, markedBy: actor.userId })
      .onConflictDoUpdate({ target: [attendance.sessionId, attendance.registrationId], set: { present: m.present, markedBy: actor.userId } })
  }
  await audit(tx, actor, { action: 'mark_attendance', entity: 'class_session', entityId: sessionId, after: { count: marks.length } })
}

export async function addAssessment(
  tx: Tx,
  actor: Actor,
  input: { registrationId: string; kind: 'assignment' | 'test' | 'capstone'; title: string; score?: number | null; maxScore?: number | null },
) {
  assertCan(actor.role, 'create', 'assessment')
  if (!input.title?.trim()) throw new Error('A title is required')
  if (input.kind !== 'capstone') {
    const { score, maxScore } = input
    if (score == null || maxScore == null) throw new Error('Score and maximum score are required')
    if (!Number.isInteger(score) || !Number.isInteger(maxScore) || maxScore <= 0 || score < 0 || score > maxScore) throw new Error('Score must be between 0 and the maximum score')
  }
  const [reg] = await tx.select().from(registrations).where(eq(registrations.id, input.registrationId))
  if (!reg) throw new Error('Registration not found')
  if (actor.role === 'trainer') {
    const mine = await tx.execute<{ n: number }>(sql`select count(*)::int as n from batch_members m join batches b on b.id = m.batch_id where m.registration_id = ${reg.id} and b.trainer_id = ${actor.userId}`)
    if (!mine.rows[0].n) throw new Error('Forbidden: this student is not in your batch')
  }
  const [a] = await tx.insert(assessments).values({ ...input, branchId: reg.branchId, createdBy: actor.userId }).returning()
  return a
}

/** Trainer sign-off on the capstone project (third certificate gate). */
export async function approveCapstone(tx: Tx, actor: Actor, assessmentId: string) {
  assertCan(actor.role, 'update', 'assessment')
  const [a] = await tx.select().from(assessments).where(eq(assessments.id, assessmentId)).for('update')
  if (!a) throw new Error('Assessment not found')
  if (a.kind !== 'capstone') throw new Error('Only a capstone project can be approved')
  if (a.approvedAt) return a
  const [u] = await tx.update(assessments).set({ approvedBy: actor.userId, approvedAt: new Date() }).where(eq(assessments.id, a.id)).returning()
  await audit(tx, actor, { action: 'approve_capstone', entity: 'assessment', entityId: a.id })
  return u
}

export async function listBatches(tx: Tx, actor: Actor) {
  assertCan(actor.role, 'read', 'batch')
  const res = await tx.execute<{ id: string; name: string; department: string; course: string | null; trainer: string | null; timing: string | null; capacity: number | null; members: number; trainer_id: string | null }>(sql`
    select b.id, b.name, d.name as department, c.title as course, u.name as trainer, b.trainer_id, b.timing, b.capacity,
      (select count(*)::int from batch_members m where m.batch_id = b.id) as members
    from batches b join departments d on d.id = b.department_id
    left join courses c on c.id = b.course_id left join users u on u.id = b.trainer_id
    where b.is_active order by b.name`)
  const all = res.rows.map((r) => ({ id: r.id, name: r.name, department: r.department, course: r.course, trainer: r.trainer, trainerId: r.trainer_id, timing: r.timing, capacity: r.capacity, members: r.members }))
  return actor.role === 'trainer' && !can(actor.role, 'create', 'batch') ? all.filter((b) => b.trainerId === actor.userId) : all
}

export type RosterRow = { registrationId: string; regNo: string; name: string; pct: number; avgScore: number | null; graded: number; present: boolean | null; capstoneId: string | null; capstoneApproved: boolean }

/** Roster of a batch, with the given day's attendance (if a session exists) and capstone state. */
export async function batchRoster(tx: Tx, actor: Actor, batchId: string, date?: string): Promise<{ sessionId: string | null; rows: RosterRow[] }> {
  assertCan(actor.role, 'read', 'batch')
  const d = date ? isoDate.parse(date) : null
  const [session] = d ? await tx.select().from(classSessions).where(and(eq(classSessions.batchId, batchId), eq(classSessions.sessionDate, d))) : []
  const res = await tx.execute<{ registration_id: string; reg_no: string; name: string; pct: number; avg_score: number | null; graded: number; present: boolean | null; capstone_id: string | null; capstone_approved: boolean | null }>(sql`
    select m.registration_id, r.reg_no, trim(p.first_name || ' ' || coalesce(p.last_name, '')) as name, a.pct, sc.avg_score, coalesce(sc.graded, 0) as graded,
      (select t.present from attendance t where t.session_id = ${session?.id ?? null}::uuid and t.registration_id = r.id) as present,
      cap.id as capstone_id, (cap.approved_at is not null) as capstone_approved
    from batch_members m join registrations r on r.id = m.registration_id join persons p on p.id = r.person_id
    join v_attendance_pct a on a.registration_id = r.id
    left join lateral (select round(100.0 * avg(g.score::numeric / g.max_score))::int as avg_score, count(*)::int as graded from assessments g where g.registration_id = r.id and g.kind <> 'capstone' and g.max_score > 0) sc on true
    left join lateral (select x.id, x.approved_at from assessments x where x.registration_id = r.id and x.kind = 'capstone' order by x.created_at desc limit 1) cap on true
    where m.batch_id = ${batchId} order by name`)
  return {
    sessionId: session?.id ?? null,
    rows: res.rows.map((r) => ({ registrationId: r.registration_id, regNo: r.reg_no, name: r.name, pct: r.pct, avgScore: r.avg_score, graded: r.graded, present: r.present, capstoneId: r.capstone_id, capstoneApproved: !!r.capstone_approved })),
  }
}

export async function listTrainers(tx: Tx) {
  const res = await tx.execute<{ id: string; name: string }>(sql`
    select u.id, u.name from users u join user_roles ur on ur.user_id = u.id
    where ur.role = 'trainer' and u.is_active and u.deleted_at is null order by u.name`)
  return res.rows
}
