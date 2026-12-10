import { withTenant } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'
import { graphs } from '@/modules/reports/graphs'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

const ISO = /^\d{4}-\d{2}-\d{2}$/

// Staff app → Graphs (as app/(panel)/graphs): the admissions work over a period (?from=&to=, the last 30 days unless
// another is picked), for the branch the app works in. The students' hold / discontinued detail stays in the panel.
export const GET = staffRoute('Graphs', async ({ ctx: { actor, isSuper }, url }) => {
  const today = todayIST()
  const d30 = new Date(Date.parse(`${today}T00:00:00Z`) - 29 * 86400000).toISOString().slice(0, 10)
  const f = url.searchParams.get('from'), t = url.searchParams.get('to')
  const from = f && ISO.test(f) && f <= today ? f : d30
  const to = t && ISO.test(t) && t >= from && t <= today ? t : today
  const g = await withTenant(actor, (tx) => graphs(tx, actor, { from, to, branchId: actor.branchId }))
  const { holds, ...rest } = g
  return plain({ ...rest, holds: { totals: holds.totals }, today, showBranches: isSuper && !actor.branchId })
})
