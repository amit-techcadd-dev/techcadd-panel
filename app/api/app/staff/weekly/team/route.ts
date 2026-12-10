import { withTenant } from '@/lib/db/withTenant'
import { groupMemberIds, groupOptions } from '@/modules/hr/groups'
import { RATING_LABEL, teamSummary } from '@/modules/hr/weekly'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Weekly Reports (as app/(panel)/weekly-reports): the branch's week, one row per person at the step they are
// at. ?week=YYYY-MM-DD (a Monday; none: this week) &group= (a team, as the panel's filter).
export const GET = staffRoute('Weekly Reports', async ({ ctx: { actor, ok, isSuper }, url }) => {
  const week = url.searchParams.get('week')
  const group = url.searchParams.get('group') || undefined
  const d = await withTenant(actor, async (tx) => {
    const only = await groupMemberIds(tx, group)
    const summary = await teamSummary(tx, actor, week, only).catch(() => teamSummary(tx, actor, null, only))
    return { summary, groups: await groupOptions(tx, actor) }
  })
  return plain({ ...d, group: group ?? '', canReview: ok('approve', 'weeklyreport'), me: actor.userId, allBranches: isSuper && !actor.branchId, ratingLabels: RATING_LABEL })
})
