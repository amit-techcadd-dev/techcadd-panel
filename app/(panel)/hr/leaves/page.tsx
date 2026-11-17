export const dynamic = 'force-dynamic'
import { HrLeavesPanel } from '@/components/hr-leaves-panel'
import { withTenant } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'
import { requirePage } from '@/lib/panel/base'
import { leaveBalances, leaveEmployees, listLeaves, type LeaveStatus } from '@/modules/hr/leaves'

const STATUSES = ['pending', 'approved', 'rejected', 'cancelled']

// Leaves (HR): what waits for a decision, every application of the year and the paid-leave balances. Year and status
// filters live in the address.
export default async function Page({ searchParams }: { searchParams: Promise<{ year?: string; status?: string }> }) {
  const { actor, ok } = await requirePage('Leaves')
  const sp = await searchParams
  const today = todayIST()
  const y = Number(sp.year)
  const year = Number.isInteger(y) && y >= 2000 && y <= 2100 ? y : Number(today.slice(0, 4))
  const status = STATUSES.includes(sp.status ?? '') ? (sp.status as LeaveStatus) : ''
  const d = await withTenant(actor, async (tx) => ({
    // pending ones of any year always show in the queue
    leaves: [...(await listLeaves(tx, actor, { status: 'pending' })), ...(await listLeaves(tx, actor, { year, status: status || undefined })).filter((l) => l.status !== 'pending' || status === 'pending')]
      .filter((l, i, a) => a.findIndex((x) => x.id === l.id) === i),
    balances: await leaveBalances(tx, actor, year),
    employees: await leaveEmployees(tx, actor),
  }))
  return <HrLeavesPanel leaves={d.leaves} balances={d.balances} employees={d.employees} year={year} status={status} me={actor.userId} today={today} can={{ approve: ok('approve', 'staff') }} />
}
