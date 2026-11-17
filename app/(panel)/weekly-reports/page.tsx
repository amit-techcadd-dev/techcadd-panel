export const dynamic = 'force-dynamic'
import { WeeklyReportsPanel } from '@/components/hr-weekly-reports'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'
import { weekStartOf } from '@/modules/hr/days'
import { teamWeek } from '@/modules/hr/reports'

// Weekly reports of the branch for one week (this week unless another is picked in the address), with who is missing.
export default async function Page({ searchParams }: { searchParams: Promise<{ week?: string }> }) {
  const { actor, ok, isSuper } = await requirePage('Weekly Reports')
  const sp = await searchParams
  const d = await withTenant(actor, (tx) => teamWeek(tx, actor, sp.week ?? null))
  return <WeeklyReportsPanel data={d} thisWeek={weekStartOf(todayIST())} me={actor.userId} canReview={ok('approve', 'weeklyreport')} allBranches={isSuper && !actor.branchId} />
}
