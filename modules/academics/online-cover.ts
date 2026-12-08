// Who changes online batches and online students. The Online Academic Manager (Online students, batch:online) runs
// them. A branch's own academic manager runs its online students too while no Online Academic Manager covers the
// branch (migration 0173: app_online_covered); once one does, the branch's manager only sees them: the batches,
// their trainer and the numbers, without changing anything. Head office always can.
import { sql } from 'drizzle-orm'
import { can } from '@/lib/auth/permissions'
import type { Actor, Tx } from '@/lib/db/withTenant'

/** Does an Online Academic Manager cover this branch (so its own manager does not run its online students)? */
export async function onlineCovered(tx: Tx, branchId: string | null | undefined): Promise<boolean> {
  if (!branchId) return false
  const [r] = (await tx.execute<{ c: boolean }>(sql`select app_online_covered(${branchId}::uuid) as c`)).rows
  return !!r?.c
}

/** May this person change online batches / online students of this branch? */
export async function runsOnline(tx: Tx, actor: Actor, branchId: string | null | undefined): Promise<boolean> {
  if (actor.role === 'super_admin') return true
  // the Online Academic Manager: the branches picked on their login (none = every branch), and their own (where
  // the online batches they make are kept)
  if (can(actor, 'online', 'batch')) return !actor.onlineBranches?.length || !branchId || branchId === actor.branchId || actor.onlineBranches.includes(branchId)
  return !(await onlineCovered(tx, branchId))
}

export const ONLINE_ELSEWHERE = 'Online batches and online students are run by the Online Academic Manager: you can see them, not change them'

/** Throws when an online batch (or an online student) is to be changed by someone who only sees it. */
export async function assertRunsOnline(tx: Tx, actor: Actor, branchId: string | null | undefined) {
  if (!(await runsOnline(tx, actor, branchId))) throw new Error(ONLINE_ELSEWHERE)
}

/** Is this registration in the Online class mode? */
export async function isOnlineStudent(tx: Tx, registrationId: string): Promise<boolean> {
  const [r] = (await tx.execute<{ y: boolean }>(sql`select exists (select 1 from registrations r join lookups l on l.id = r.class_mode_id
    where r.id = ${registrationId}::uuid and l.kind = 'class_mode' and lower(trim(l.value)) = 'online') as y`)).rows
  return !!r?.y
}

export type BranchOnlineBatch = { id: string; name: string; course: string | null; trainer: string | null; start: string | null; end: string | null; days: number[] | null; here: number; total: number; branch: string }
/** The online batches (any branch) holding this branch's students: for its academic manager to see (no student names). */
export async function branchOnlineBatches(tx: Tx, branchId: string | null | undefined): Promise<BranchOnlineBatch[]> {
  if (!branchId) return []
  return (await tx.execute<{ batch_id: string; name: string; course: string | null; trainer: string | null; start_time: string | null; end_time: string | null; days: number[] | null; here: number; total: number; batch_branch: string }>(sql`
    select * from app_branch_online_batches(${branchId}::uuid)`)).rows
    .map((r) => ({ id: r.batch_id, name: r.name, course: r.course, trainer: r.trainer, start: r.start_time, end: r.end_time, days: r.days, here: Number(r.here), total: Number(r.total), branch: r.batch_branch }))
}
