// A class day's exceptions (Class Management / My Classes → Today):
//   holiday     no class that day, with a remark: for one batch, every batch of the branch, or every branch (head
//               office). It is not a class day, so it counts in nobody's attendance, and no attendance is marked on it
//               (migration 0130v; app_course_attendance leaves it out). Tick: Attendance → Holidays.
//   stand-in    the batch's trainer is away that day: another trainer takes the class, with a remark. On that day the
//               stand-in works on the batch like its trainer (attendance, topics); the class lists it in their My
//               Classes. Tick: Attendance → Stand-in trainer.
// A student on leave (L) is marked with the attendance itself (markAttendance, leave: true).
import { sql } from 'drizzle-orm'
import { z } from 'zod'
import { audit } from '@/lib/audit'
import { assertCan } from '@/lib/auth/permissions'
import type { Actor, Tx } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'

const uuid = z.string().uuid()
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a day')
const addDays = (day: string, n: number) => { const d = new Date(`${day}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }

export type HolidayScope = 'batch' | 'branch' | 'all'
export type DayHoliday = { id: string; remark: string; scope: HolidayScope }
export type DayStandIn = { id: string; name: string; note: string | null }
export type ClassDayInfo = { holiday: DayHoliday | null; standIn: DayStandIn | null }

async function batchOf(tx: Tx, batchId: string) {
  const [b] = (await tx.execute<{ id: string; branch_id: string; trainer_id: string | null; name: string }>(sql`
    select id, branch_id, trainer_id, name from batches where id = ${uuid.parse(batchId)} and deleted_at is null`)).rows
  if (!b) throw new Error('Batch not found')
  return b
}

/** The holiday of a batch on a day (its own, its branch's or every branch's), else null. */
export async function holidayOf(tx: Tx, batchId: string, day: string): Promise<DayHoliday | null> {
  const [h] = (await tx.execute<{ id: string; remark: string; batch_id: string | null; branch_id: string | null }>(sql`
    select h.id, h.remark, h.batch_id, h.branch_id from class_holidays h join batches b on b.id = ${batchId}
    where h.day = ${day}::date and (h.batch_id = b.id or (h.batch_id is null and (h.branch_id is null or h.branch_id = b.branch_id)))
    order by h.batch_id nulls last, h.branch_id nulls last limit 1`)).rows
  if (!h) {
    // a trainer of another branch (trainer request) cannot read that branch's own rows: ask as head office
    const [r] = (await tx.execute<{ remark: string | null }>(sql`select app_class_holiday(${batchId}::uuid, ${day}::date) as remark`)).rows
    return r?.remark ? { id: '', remark: r.remark, scope: 'branch' } : null
  }
  return { id: h.id, remark: h.remark, scope: h.batch_id ? 'batch' : h.branch_id ? 'branch' : 'all' }
}

/** Holidays of a batch over several days: day → remark. */
export async function holidaysOf(tx: Tx, batchId: string, days: string[]): Promise<Record<string, string>> {
  if (!days.length) return {}
  const rows = (await tx.execute<{ day: string; remark: string | null }>(sql`
    select d::text as day, app_class_holiday(${batchId}::uuid, d) as remark from unnest(${`{${days.join(',')}}`}::date[]) d`)).rows
  return Object.fromEntries(rows.filter((r) => r.remark).map((r) => [r.day, r.remark!]))
}

export async function standInOf(tx: Tx, batchId: string, day: string): Promise<DayStandIn | null> {
  const [s] = (await tx.execute<{ id: string; name: string; note: string | null }>(sql`
    select s.stand_in_id as id, u.name, s.stand_in_note as note from class_sessions s join users u on u.id = s.stand_in_id
    where s.batch_id = ${batchId} and s.session_date = ${day}::date`)).rows
  return s ?? null
}

/** Stand-ins of a batch over several days: day → trainer's name. */
export async function standInsOf(tx: Tx, batchId: string, from: string, to: string): Promise<Record<string, string>> {
  const rows = (await tx.execute<{ day: string; name: string }>(sql`
    select s.session_date::text as day, u.name from class_sessions s join users u on u.id = s.stand_in_id
    where s.batch_id = ${batchId} and s.session_date between ${from}::date and ${to}::date`)).rows
  return Object.fromEntries(rows.map((r) => [r.day, r.name]))
}

/** Whether this person takes the batch's class that day in place of its trainer. */
export async function standsIn(tx: Tx, userId: string, batchId: string, day = todayIST()) {
  return (await tx.execute(sql`select 1 from class_sessions where batch_id = ${batchId} and session_date = ${day}::date and stand_in_id = ${userId}`)).rows.length > 0
}

export async function classDayInfo(tx: Tx, batchId: string, day: string): Promise<ClassDayInfo> {
  const d = isoDate.parse(day)
  return { holiday: await holidayOf(tx, batchId, d), standIn: await standInOf(tx, batchId, d) }
}

/** The classes this person takes in place of their trainers, from yesterday on: batch → days. */
export async function myStandIns(tx: Tx, actor: Actor): Promise<Map<string, string[]>> {
  const rows = (await tx.execute<{ batch_id: string; day: string }>(sql`
    select batch_id, session_date::text as day from class_sessions where stand_in_id = ${actor.userId} and session_date >= ${addDays(todayIST(), -1)}::date order by session_date`)).rows
  const out = new Map<string, string[]>()
  for (const r of rows) out.set(r.batch_id, [...(out.get(r.batch_id) ?? []), r.day])
  return out
}

const holidayInput = z.object({
  batchId: uuid, day: isoDate, scope: z.enum(['batch', 'branch', 'all']),
  remark: z.string().trim().min(2, 'Write the remark: why there is no class (e.g. Diwali)').max(300),
})

/** Marks a day as a holiday (no class) for the batch, its whole branch, or every branch (head office only). */
export async function setHoliday(tx: Tx, actor: Actor, raw: z.input<typeof holidayInput>) {
  assertCan(actor, 'holiday', 'attendance')
  const input = holidayInput.parse(raw)
  const b = await batchOf(tx, input.batchId)
  if (input.scope === 'all' && actor.role !== 'super_admin') throw new Error('Only head office can set a holiday for every branch')
  if (input.day > addDays(todayIST(), 366)) throw new Error('A holiday can be set up to a year ahead')
  const branchId = input.scope === 'all' ? null : b.branch_id
  const batchId = input.scope === 'batch' ? b.id : null
  const [h] = (await tx.execute<{ id: string }>(sql`
    insert into class_holidays (branch_id, batch_id, day, remark, created_by) values (${branchId}, ${batchId}, ${input.day}::date, ${input.remark}, ${actor.userId})
    on conflict (coalesce(branch_id, '00000000-0000-0000-0000-000000000000'::uuid), coalesce(batch_id, '00000000-0000-0000-0000-000000000000'::uuid), day)
    do update set remark = excluded.remark returning id`)).rows
  await audit(tx, actor, { action: 'set_holiday', entity: 'class_holiday', entityId: h.id, after: { ...input, batch: b.name } })
  return h.id
}

/** Takes a holiday off again: the day is a class day once more. */
export async function removeHoliday(tx: Tx, actor: Actor, id: string) {
  assertCan(actor, 'holiday', 'attendance')
  const [h] = (await tx.execute<{ branch_id: string | null; day: string; remark: string }>(sql`delete from class_holidays where id = ${uuid.parse(id)} returning branch_id, day::text, remark`)).rows
  if (!h) throw new Error('This holiday is no longer there')
  if (!h.branch_id && actor.role !== 'super_admin') throw new Error('Only head office can take off a holiday of every branch')
  await audit(tx, actor, { action: 'remove_holiday', entity: 'class_holiday', entityId: id, before: h })
}

const standInInput = z.object({ batchId: uuid, day: isoDate, trainerId: uuid.nullable(), note: z.string().trim().max(300).nullable().optional() })

/**
 * Sets (or with trainerId null, takes away) the trainer who takes the batch's class that day in place of its trainer.
 * The day's class is made when there is none (its topics are left as they are).
 */
export async function setStandIn(tx: Tx, actor: Actor, raw: z.input<typeof standInInput>) {
  assertCan(actor, 'standin', 'attendance')
  const input = standInInput.parse(raw)
  const b = await batchOf(tx, input.batchId)
  if (input.day > addDays(todayIST(), 60)) throw new Error('A stand-in trainer can be set up to 60 days ahead')
  if (input.trainerId) {
    if (input.trainerId === b.trainer_id) throw new Error('That is the batch’s own trainer: pick the trainer who takes the class instead')
    const ok = (await tx.execute(sql`
      select 1 from users u where u.id = ${input.trainerId} and u.is_active and u.deleted_at is null
        and exists (select 1 from user_roles ur join roles ro on ro.key = ur.role where ur.user_id = u.id and 'teaching:read' = any(ro.permissions))`)).rows.length
    if (!ok) throw new Error('Pick an active trainer')
    if (await holidayOf(tx, b.id, input.day)) throw new Error('That day is a holiday: there is no class to take')
  }
  const note = input.trainerId ? (input.note?.trim() || null) : null
  if (!input.trainerId) {
    // taken away: the day's class stays as it was (no class is made for it)
    const res = await tx.execute(sql`update class_sessions set stand_in_id = null, stand_in_note = null, stand_in_by = null where batch_id = ${b.id} and session_date = ${input.day}::date and stand_in_id is not null`)
    if (res.rowCount) await audit(tx, actor, { action: 'remove_stand_in', entity: 'batch', entityId: b.id, after: { day: input.day } })
    return null
  }
  const [s] = (await tx.execute<{ id: string }>(sql`
    insert into class_sessions (batch_id, branch_id, session_date, created_by, stand_in_id, stand_in_note, stand_in_by)
    values (${b.id}, ${b.branch_id}, ${input.day}::date, ${actor.userId}, ${input.trainerId}, ${note}, ${actor.userId})
    on conflict (batch_id, session_date) do update set stand_in_id = excluded.stand_in_id, stand_in_note = excluded.stand_in_note, stand_in_by = excluded.stand_in_by
    returning id`)).rows
  await audit(tx, actor, { action: 'set_stand_in', entity: 'class_session', entityId: s.id, after: { batch: b.name, day: input.day, trainerId: input.trainerId, note } })
  return s.id
}
