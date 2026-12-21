// Season timings (0191): Techcadd's office hours change with the season. Admin (staff:plan) sets each season once - a
// name, the month-days it runs every year and its shift - for one branch or (head office) every branch. On those days
// it is the shift of every employee who follows season timings (late / early / worked are counted against it); a
// special-day shift still wins, and someone on their own hours is taken off season timings here.
import { and, eq, inArray, sql } from 'drizzle-orm'
import { assertCan } from '@/lib/auth/permissions'
import { audit } from '@/lib/audit'
import { hrEmployees, hrSeasons } from '@/lib/db/schema'
import type { Actor, Tx } from '@/lib/db/withTenant'
import { breakError, MD, mdText, seasonsOverlap, validShiftTime } from './days'

const UUID = /^[0-9a-f-]{36}$/i

export type SeasonRow = { id: string; branchId: string | null; everyBranch: boolean; name: string; fromMd: string; toMd: string; shiftStart: string; shiftEnd: string; breakStart: string | null; breakEnd: string | null }

/** The seasons a branch uses (its own and every branch's), in the order of the year. */
export async function listSeasons(tx: Tx, branchId: string): Promise<SeasonRow[]> {
  if (!UUID.test(branchId)) return []
  const rows = await tx.select().from(hrSeasons).where(sql`${hrSeasons.branchId} IS NULL OR ${hrSeasons.branchId} = ${branchId}`).orderBy(hrSeasons.fromMd)
  return rows.map((r) => ({ id: r.id, branchId: r.branchId, everyBranch: r.branchId === null, name: r.name, fromMd: r.fromMd, toMd: r.toMd, shiftStart: r.shiftStart, shiftEnd: r.shiftEnd, breakStart: r.breakStart ?? null, breakEnd: r.breakEnd ?? null }))
}

export type SeasonInput = { id?: string | null; branchId: string | null; everyBranch?: boolean; name: string; fromMd: string; toMd: string; shiftStart: string; shiftEnd: string; breakStart?: string | null; breakEnd?: string | null }

/** Adds a season, or changes one (id given). Seasons of the same branch (or both every-branch) may not share a day. */
export async function saveSeason(tx: Tx, actor: Actor, p: SeasonInput) {
  assertCan(actor, 'plan', 'staff')
  const isSuper = actor.role === 'super_admin'
  const every = isSuper && !!p.everyBranch
  const branchId = every ? null : isSuper ? p.branchId : actor.branchId
  if (!every && (!branchId || !UUID.test(branchId))) throw new Error('Pick a branch')
  const name = String(p.name ?? '').trim().slice(0, 60)
  if (!name) throw new Error('Name the season, e.g. Summer')
  if (!MD.test(p.fromMd) || !MD.test(p.toMd)) throw new Error('Pick the day and month the season starts and ends')
  if (!validShiftTime(p.shiftStart) || !validShiftTime(p.shiftEnd)) throw new Error('Pick the office opening and closing times')
  if (p.shiftStart === p.shiftEnd) throw new Error('The office cannot open and close at the same time')
  const bs = p.breakStart || null, be = p.breakEnd || null
  const bErr = breakError(p.shiftStart, p.shiftEnd, bs, be)
  if (bErr) throw new Error(bErr)
  const id = p.id && UUID.test(p.id) ? p.id : null
  // the same branch (or every branch) cannot have two seasons on one day
  const same = await tx.select().from(hrSeasons).where(sql`coalesce(${hrSeasons.branchId}, '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(${branchId}::uuid, '00000000-0000-0000-0000-000000000000'::uuid)`)
  const clash = same.find((s) => s.id !== id && seasonsOverlap(s, p))
  if (clash) throw new Error(`These days overlap the season “${clash.name}” (${mdText(clash.fromMd)} to ${mdText(clash.toMd)}): change that one first`)
  const v = { branchId, name, fromMd: p.fromMd, toMd: p.toMd, shiftStart: p.shiftStart, shiftEnd: p.shiftEnd, breakStart: bs, breakEnd: be }
  if (id) {
    const [cur] = await tx.select().from(hrSeasons).where(eq(hrSeasons.id, id))
    if (!cur) throw new Error('Season not found')
    if (cur.branchId === null && !isSuper) throw new Error('Only head office changes an every-branch season')
    await tx.update(hrSeasons).set(v).where(eq(hrSeasons.id, id))
    await audit(tx, actor, { action: 'update', entity: 'hr_season', entityId: id, before: cur, after: v })
    return { id }
  }
  const [row] = await tx.insert(hrSeasons).values({ ...v, createdBy: actor.userId }).returning({ id: hrSeasons.id })
  await audit(tx, actor, { action: 'create', entity: 'hr_season', entityId: row.id, after: v })
  return row
}

export async function deleteSeason(tx: Tx, actor: Actor, id: string) {
  assertCan(actor, 'plan', 'staff')
  if (!UUID.test(id)) throw new Error('Season not found')
  const [cur] = await tx.select().from(hrSeasons).where(eq(hrSeasons.id, id))
  if (!cur) throw new Error('Season not found')
  if (cur.branchId === null && actor.role !== 'super_admin') throw new Error('Only head office removes an every-branch season')
  await tx.delete(hrSeasons).where(eq(hrSeasons.id, id))
  await audit(tx, actor, { action: 'delete', entity: 'hr_season', entityId: id, before: cur })
}

/** Puts employees on (or takes them off) season timings: staff:update, as for their shift. */
export async function setFollowSeason(tx: Tx, actor: Actor, p: { userIds: string[]; follow: boolean }) {
  assertCan(actor, 'update', 'staff')
  const ids = [...new Set(p.userIds.map(String))].filter((x) => UUID.test(x))
  if (!ids.length) throw new Error('Pick the employees')
  const done = await tx.update(hrEmployees).set({ followSeason: !!p.follow, updatedBy: actor.userId, updatedAt: new Date() })
    .where(and(inArray(hrEmployees.userId, ids), actor.role === 'super_admin' ? undefined : eq(hrEmployees.branchId, actor.branchId ?? '00000000-0000-0000-0000-000000000000')))
    .returning({ userId: hrEmployees.userId })
  await audit(tx, actor, { action: 'update', entity: 'hr_employee_season', after: { userIds: done.map((d) => d.userId), follow: !!p.follow } })
  return done.length
}
