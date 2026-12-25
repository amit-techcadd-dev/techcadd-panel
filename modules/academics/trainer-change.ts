// "Change trainer" (migration 0195): the trainer of a batch asks for one of its students to go to another trainer. The
// academic manager (Batches: add / remove students) sees it on Requests from Trainers and moves the student into another
// batch (with another trainer; also of another branch, for whoever reaches that batch: head office, the Online Academic
// Manager for online batches), or turns it down. The next trainer can ask the same later (back to the first, or anyone).
// Nothing the student did is lost: attendance is their own, and the trigger of 0195 writes the old batch's syllabus
// ticks on the student as they leave it.
import { sql } from 'drizzle-orm'
import { z } from 'zod'
import { audit } from '@/lib/audit'
import { assertCan, can } from '@/lib/auth/permissions'
import { withBranchReach, type Actor, type Tx } from '@/lib/db/withTenant'
import { addBatchMember } from './service'
import { myStudent } from './trainer-asks'

const uuid = z.string().uuid()
const note = (v: string | null | undefined) => v?.trim().slice(0, 300) || null

/** The batch's trainer asks for this student to go to another trainer. One open request per student. */
export async function askTrainerChange(tx: Tx, actor: Actor, batchId: string, registrationId: string, why: string | null) {
  const s = await myStudent(tx, actor, batchId, registrationId)
  const [open] = (await tx.execute(sql`select 1 from trainer_change_requests where registration_id = ${uuid.parse(registrationId)} and status = 'pending'`)).rows
  if (open) throw new Error(`A trainer change for ${s.name} is already waiting for the academic manager`)
  const [row] = (await tx.execute<{ id: string }>(sql`
    insert into trainer_change_requests (branch_id, registration_id, batch_id, requested_by, note)
    values (${s.branch_id}, ${registrationId}, ${s.id}, ${actor.userId}, ${note(why)}) returning id`)).rows
  await audit(tx, actor, { action: 'ask_trainer_change', entity: 'registration', entityId: registrationId, after: { batchId: s.id, note: note(why) } })
  return row.id
}

export type TrainerChange = {
  id: string; registrationId: string; regNo: string; student: string; course: string | null
  batchId: string; batch: string; trainer: string | null; by: string; byId: string; note: string | null; at: string
  status: 'pending' | 'moved' | 'rejected' | 'cancelled'; toBatch: string | null; decidedBy: string | null; decisionNote: string | null
  /** the student is still in the batch the request was sent from */
  stillThere: boolean
}

/** open: waiting; else answered in the last 60 days. A trainer with no other say sees only what they sent. */
export async function listTrainerChanges(tx: Tx, actor: Actor, open = true): Promise<TrainerChange[]> {
  if (!can(actor, 'members', 'batch') && !can(actor, 'all', 'batch') && !can(actor, 'read', 'teaching')) throw new Error('Forbidden')
  const mineOnly = !can(actor, 'members', 'batch') && !can(actor, 'all', 'batch')
  const rows = (await tx.execute<{ id: string; registration_id: string; reg_no: string; student: string; course: string | null; batch_id: string; batch: string; trainer: string | null
    by: string; by_id: string; note: string | null; at: string; status: TrainerChange['status']; to_batch: string | null; decided: string | null; decision_note: string | null; still: boolean }>(sql`
    select q.id, q.registration_id, r.reg_no, trim(p.first_name || ' ' || coalesce(p.last_name, '')) as student, coalesce(c.title, r.custom_course_title) as course,
      q.batch_id, b.name as batch, tu.name as trainer, u.name as by, q.requested_by as by_id, q.note, q.created_at::text as at, q.status, tb.name as to_batch, d.name as decided, q.decision_note,
      exists (select 1 from batch_members m where m.batch_id = q.batch_id and m.registration_id = q.registration_id) as still
    from trainer_change_requests q join registrations r on r.id = q.registration_id join persons p on p.id = r.person_id left join courses c on c.id = r.course_id
      join batches b on b.id = q.batch_id left join users tu on tu.id = b.trainer_id join users u on u.id = q.requested_by
      left join batches tb on tb.id = q.to_batch_id left join users d on d.id = q.decided_by
    where ${open ? sql`q.status = 'pending'` : sql`q.status <> 'pending' and q.created_at > now() - interval '60 days'`}
      and (${!mineOnly} or q.requested_by = ${actor.userId})
      and (${actor.role !== 'super_admin' || !actor.branchId} or q.branch_id = ${actor.branchId ?? null}::uuid)
    order by q.created_at desc limit 300`)).rows
  return rows.map((r) => ({ id: r.id, registrationId: r.registration_id, regNo: r.reg_no, student: r.student, course: r.course, batchId: r.batch_id, batch: r.batch,
    trainer: r.trainer, by: r.by, byId: r.by_id, note: r.note, at: r.at, status: r.status, toBatch: r.to_batch, decidedBy: r.decided, decisionNote: r.decision_note, stillThere: !!r.still }))
}

/**
 * The academic manager's answer. toBatchId: the student goes into that batch (its trainer teaches them from now on)
 * and leaves the old one, keeping their attendance and syllabus. null: turned down (with a reason).
 */
export async function decideTrainerChange(tx: Tx, actor: Actor, id: string, toBatchId: string | null, why: string | null) {
  assertCan(actor, 'members', 'batch')
  const [q] = (await tx.execute<{ id: string; registration_id: string; batch_id: string; status: string }>(sql`
    select id, registration_id, batch_id, status from trainer_change_requests where id = ${uuid.parse(id)} for update`)).rows
  if (!q) throw new Error('Request not found')
  if (q.status !== 'pending') throw new Error('This request is already answered')
  if (!toBatchId) {
    if ((why ?? '').trim().length < 3) throw new Error('Say why it is turned down')
    await tx.execute(sql`update trainer_change_requests set status = 'rejected', decided_by = ${actor.userId}, decided_at = now(), decision_note = ${note(why)} where id = ${q.id}`)
    await audit(tx, actor, { action: 'reject_trainer_change', entity: 'registration', entityId: q.registration_id, after: { requestId: q.id, note: note(why) } })
    return
  }
  const to = uuid.parse(toBatchId)
  if (to === q.batch_id) throw new Error('Pick another batch: the student is in this one now')
  const [already] = (await tx.execute(sql`select 1 from batch_members where batch_id = ${to} and registration_id = ${q.registration_id}`)).rows
  if (!already) await addBatchMember(tx, actor, to, q.registration_id)
  // one student, one batch: out of the old batch and any other they are still in. With every branch's reach (checked
  // above: the request and the new batch are this manager's), since the old batch may be one their own reach does not
  // show (another branch, or an offline batch for the Online Academic Manager), where the delete would quietly do
  // nothing and leave the student in both. Ticks, attendance, notes and tests stay with the student (0195).
  const left = await withBranchReach(tx, async () => (await tx.execute<{ batch_id: string }>(sql`
    delete from batch_members where registration_id = ${q.registration_id} and batch_id <> ${to} returning batch_id`)).rows)
  for (const l of left) await audit(tx, actor, { action: 'remove_member', entity: 'batch', entityId: l.batch_id, before: { registrationId: q.registration_id }, after: { trainerChange: q.id, to } })
  await tx.execute(sql`update trainer_change_requests set status = 'moved', to_batch_id = ${to}, decided_by = ${actor.userId}, decided_at = now(), decision_note = ${note(why)} where id = ${q.id}`)
  await audit(tx, actor, { action: 'move_trainer_change', entity: 'registration', entityId: q.registration_id, after: { requestId: q.id, from: q.batch_id, to } })
}

/** The trainer takes back a request still waiting. */
export async function cancelTrainerChange(tx: Tx, actor: Actor, id: string) {
  const [q] = (await tx.execute<{ id: string; registration_id: string }>(sql`
    update trainer_change_requests set status = 'cancelled', decided_by = ${actor.userId}, decided_at = now()
    where id = ${uuid.parse(id)} and status = 'pending' and requested_by = ${actor.userId} returning id, registration_id`)).rows
  if (!q) throw new Error('This request is no longer waiting')
  await audit(tx, actor, { action: 'cancel_trainer_change', entity: 'registration', entityId: q.registration_id, after: { requestId: q.id } })
}

/** The bell: changes waiting for whoever moves students. */
export async function trainerChangeCount(tx: Tx, actor: Actor): Promise<number> {
  if (!can(actor, 'members', 'batch')) return 0
  const all = actor.role === 'super_admin' && !actor.branchId
  return Number((await tx.execute<{ n: number }>(sql`select count(*)::int as n from trainer_change_requests where status = 'pending'
    and (${all} or branch_id = ${actor.branchId ?? null}::uuid or ${can(actor, 'online', 'batch')})`)).rows[0]?.n ?? 0)
}
