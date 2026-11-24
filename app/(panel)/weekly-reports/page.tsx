export const dynamic = 'force-dynamic'
import { TeamSummaryPanel } from '@/components/hr-weekly-summary'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { teamSummary } from '@/modules/hr/weekly'

// Weekly Reports: the branch's week (this week unless another is picked), one row per person at the step they are at:
// their report, the manager's summary (draft / shared), their acknowledgement. Open → the person's whole week.
export default async function Page({ searchParams }: { searchParams: Promise<{ week?: string }> }) {
  const { actor, ok, isSuper } = await requirePage('Weekly Reports')
  const sp = await searchParams
  const d = await withTenant(actor, (tx) => teamSummary(tx, actor, sp.week ?? null)).catch(() => withTenant(actor, (tx) => teamSummary(tx, actor, null)))
  return <TeamSummaryPanel data={d} base="/weekly-reports" canReview={ok('approve', 'weeklyreport')} me={actor.userId} allBranches={isSuper && !actor.branchId} />
}
