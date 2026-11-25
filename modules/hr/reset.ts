// Settings -> Reset HR data (head office only): a branch (or every branch) starts its HR afresh from a day. What is
// ticked is reset; nothing else is touched. Locked payrolls and released payslips always stay.
//   attendance   records before the day deleted, those days not counted (not absent, not cut from pay); waiting
//                attendance corrections before it closed                                   (resetAttendance, 0146)
//   leaves       waiting leave applications starting before the day cancelled; the balances count leaves from the day
//                on (and drop that leave year's "already used" opening counts)              (hr_settings.leaves_from)
//   tasks        open / in-progress tasks given before the day cancelled
//   reports      weekly reports of weeks before the day are not overdue                     (hr_settings.reports_from)
//   payroll      draft payrolls of months before the day's month deleted
import { and, eq, sql } from 'drizzle-orm'
import { audit } from '@/lib/audit'
import { assertCan } from '@/lib/auth/permissions'
import { branches, hrPayrollRuns, hrSettings } from '@/lib/db/schema'
import type { Actor, Tx } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'
import { resetAttendance } from './attendance'
import { branchRules } from './core'

const tomorrowIST = () => new Date(Date.parse(`${todayIST()}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)

export type ResetParts = { attendance?: boolean; leaves?: boolean; tasks?: boolean; reports?: boolean; payroll?: boolean }
const UUID = /^[0-9a-f-]{36}$/i

export async function resetHrData(tx: Tx, actor: Actor, p: { branchId: string; from: string; confirm: string; parts: ResetParts }) {
  if (actor.role !== 'super_admin') throw new Error('Forbidden: only head office resets HR data')
  assertCan(actor, 'times', 'staff')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.from)) throw new Error('Pick the day to start from')
  // tomorrow = everything so far (today too) is reset
  if (p.from > tomorrowIST()) throw new Error('The start day can be tomorrow at the latest (tomorrow = reset everything so far, today too)')
  if ((p.confirm ?? '').trim().toUpperCase() !== 'RESET') throw new Error('Type RESET to confirm')
  const parts = p.parts ?? {}
  if (!Object.values(parts).some(Boolean)) throw new Error('Tick what to reset')
  const list = p.branchId === 'all'
    ? await tx.select({ id: branches.id, name: branches.name }).from(branches).where(eq(branches.status, 'active'))
    : UUID.test(p.branchId) ? await tx.select({ id: branches.id, name: branches.name }).from(branches).where(eq(branches.id, p.branchId)) : []
  if (!list.length) throw new Error('Pick a branch')
  const done = { branches: list.length, attendance: 0, leaves: 0, tasks: 0, payroll: 0 }
  for (const b of list) {
    if (parts.attendance) done.attendance += (await resetAttendance(tx, actor, { branchId: b.id, from: p.from, confirm: 'RESET' })).deleted
    if (parts.leaves || parts.reports) {
      const cur = await branchRules(tx, b.id)
      const set = { ...(parts.leaves ? { leavesFrom: p.from } : {}), ...(parts.reports ? { reportsFrom: p.from } : {}), updatedBy: actor.userId, updatedAt: new Date() }
      await tx.insert(hrSettings).values({ branchId: b.id, weeklyOff: cur.weeklyOff, paidLeavesYear: cur.paidLeavesYear, graceMins: cur.graceMins, leaveRecommenders: cur.leaveRecommenders, ...set })
        .onConflictDoUpdate({ target: hrSettings.branchId, set })
    }
    if (parts.leaves) {
      const r = await tx.execute(sql`update hr_leaves set status = 'cancelled', decided_by = ${actor.userId}, decided_at = now(), decision_note = 'HR data reset by head office'
        where branch_id = ${b.id} and status = 'pending' and from_day < ${p.from}::date`)
      done.leaves += r.rowCount ?? 0
    }
    if (parts.tasks) {
      const r = await tx.execute(sql`update tasks set status = 'cancelled', updated_at = now() where branch_id = ${b.id} and status in ('open', 'in_progress')
        and (created_at at time zone 'Asia/Kolkata')::date < ${p.from}::date`)
      done.tasks += r.rowCount ?? 0
    }
    if (parts.payroll) {
      const gone = await tx.delete(hrPayrollRuns).where(and(eq(hrPayrollRuns.branchId, b.id), eq(hrPayrollRuns.status, 'draft'), sql`${hrPayrollRuns.month} < ${p.from.slice(0, 7)}`)).returning({ id: hrPayrollRuns.id })
      done.payroll += gone.length
    }
  }
  await audit(tx, actor, { action: 'reset', entity: 'hr_data', entityId: p.branchId === 'all' ? undefined : list[0].id, after: { from: p.from, parts, ...done } })
  return done
}
