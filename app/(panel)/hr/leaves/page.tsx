export const dynamic = 'force-dynamic'
import { HrLeavesPanel } from '@/components/hr-leaves-panel'
import { withTenant } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'
import { requirePage } from '@/lib/panel/base'
import { sql } from 'drizzle-orm'
import { branchRules } from '@/modules/hr/core'
import { leaveYearOf } from '@/modules/hr/days'
import { groupMemberIds, groupOptions } from '@/modules/hr/groups'
import { leaveBalances, leaveEmployees, listLeaves, listLeaveTypes, whoIsOff, type LeaveStatus } from '@/modules/hr/leaves'

const STATUSES = ['pending', 'approved', 'rejected', 'cancelled']

// Leaves (HR): what waits for a decision, who is off in a month, every application of the leave year (April to March), the balances per kind
// of leave and the leave types. Year, month and status filters live in the address.
export default async function Page({ searchParams }: { searchParams: Promise<{ year?: string; status?: string; month?: string; group?: string }> }) {
  const { actor, ok, isSuper } = await requirePage('Leaves')
  const sp = await searchParams
  const today = todayIST()
  const y = Number(sp.year)
  const year = Number.isInteger(y) && y >= 2000 && y <= 2100 ? y : leaveYearOf(today)
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month ?? '') ? sp.month! : today.slice(0, 7)
  const status = STATUSES.includes(sp.status ?? '') ? (sp.status as LeaveStatus) : ''
  const d = await withTenant(actor, async (tx) => ({
    // pending ones of any year always show in the queue
    leaves: [...(await listLeaves(tx, actor, { status: 'pending' })), ...(await listLeaves(tx, actor, { year, status: status || undefined })).filter((l) => l.status !== 'pending' || status === 'pending')]
      .filter((l, i, a) => a.findIndex((x) => x.id === l.id) === i),
    balances: await leaveBalances(tx, actor, year),
    employees: await leaveEmployees(tx, actor),
    types: await listLeaveTypes(tx, actor, { all: true }),
    off: await whoIsOff(tx, actor, month),
    // the leave chain of the branch the page is on: the roles that allow a leave before HR decides
    chain: actor.branchId ? {
      branchId: actor.branchId, roles: (await branchRules(tx, actor.branchId)).leaveRecommenders,
      options: (await tx.execute<{ key: string; name: string }>(sql`select key, name from roles where kind = 'staff' and key not in ('attendance_kiosk', 'printing') order by name`)).rows,
    } : null,
    groups: await groupOptions(tx, actor),
    only: await groupMemberIds(tx, sp.group),
  }))
  // a group picked: only its people (waiting, applications, balances, who is off)
  const { only, ...rest } = d
  const keep = (u: string) => !only || only.has(u)
  const v = { ...rest, leaves: rest.leaves.filter((l) => keep(l.userId)), balances: rest.balances.filter((b) => keep(b.userId)), off: rest.off.map((o) => ({ ...o, people: o.people.filter((p) => keep(p.userId)) })) }
  return <HrLeavesPanel {...v} group={sp.group ?? ''} month={month} year={year} status={status} me={actor.userId} today={today} isSuper={isSuper} can={{ approve: ok('approve', 'staff'), types: ok('leave', 'staff') }} />
}
