export const dynamic = 'force-dynamic'
import { TeamSummaryPanel } from '@/components/hr-weekly-summary'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { groupMemberIds, groupOptions } from '@/modules/hr/groups'
import { teamSummary } from '@/modules/hr/weekly'

// Weekly Reports: the branch's week (this week unless another is picked), one row per person at the step they are at:
// their report, the manager's summary (draft / shared), their acknowledgement. Open → the person's whole week.
export default async function Page({ searchParams }: { searchParams: Promise<{ week?: string; group?: string }> }) {
  const { actor, ok, isSuper } = await requirePage('Weekly Reports')
  const sp = await searchParams
  const { d, groups } = await withTenant(actor, async (tx) => {
    const only = await groupMemberIds(tx, sp.group)
    const d = await teamSummary(tx, actor, sp.week ?? null, only).catch(() => teamSummary(tx, actor, null, only))
    return { d, groups: await groupOptions(tx, actor) }
  })
  return <TeamSummaryPanel data={d} groups={groups} group={sp.group ?? ''} base="/weekly-reports" canReview={ok('approve', 'weeklyreport')} me={actor.userId} allBranches={isSuper && !actor.branchId} />
}
