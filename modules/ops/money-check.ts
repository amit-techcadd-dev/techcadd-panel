// The Money Check page (head office): the nightly reconciliation run again now, so every mismatch shows where it is —
// branch, student, receipt, amount, day — with the last scheduled run next to it. Read-only, like the job.
import { sql } from 'drizzle-orm'
import { withSystem, type Actor, type Tx } from '@/lib/db/withTenant'
import { can } from '@/lib/auth/permissions'
import { reconcile, type Problem } from './reconcile'

export type MoneyCheck = {
  checkedAt: string
  branches: number
  payments: number
  problems: Problem[]
  /** the last scheduled run: when, and how many mismatches it found */
  lastRun: { at: string; ok: boolean | null; problems: number | null } | null
}

export async function moneyCheck(tx: Tx, actor: Actor): Promise<MoneyCheck> {
  if (actor.role !== 'super_admin' || !can(actor, 'update', 'setting')) throw new Error('Forbidden: head office only')
  const [last] = (await tx.execute<{ started_at: string; ok: boolean | null; problems: number | null }>(sql`
    select started_at::text, ok, (summary->>'problemCount')::int as problems from job_runs where job = 'reconcile' order by started_at desc limit 1`)).rows
  // the same check as the job, on every branch (as the job runs it)
  const res = await withSystem((s) => reconcile(s))
  return {
    checkedAt: new Date().toISOString(), branches: res.branches, payments: res.payments, problems: res.problems,
    lastRun: last ? { at: new Date(last.started_at).toISOString(), ok: last.ok, problems: last.problems } : null,
  }
}
