import { withTenant } from '@/lib/db/withTenant'
import { reports } from '@/modules/reports/service'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Reports (as app/(panel)/reports): dues by age, the enquiry funnel, branches, sources and students by
// status, live from the records, for the branch the app works in (head office with none picked: every branch). Money
// is 0 and money false without Reports → "See money". The panel's activity log stays in the panel.
export const GET = staffRoute('Reports', async ({ ctx: { actor, isSuper } }) => {
  const data = await withTenant(actor, (tx) => reports(tx, actor, actor.branchId))
  return plain({ ...data, showBranches: isSuper && !actor.branchId })
})
