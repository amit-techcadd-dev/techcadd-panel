import { teamProgress } from '@/modules/reports/team-progress'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'
import { oneOf, param } from '../shared'

export const dynamic = 'force-dynamic'

const ISO = /^\d{4}-\d{2}-\d{2}$/
const today = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10)

// Staff app → Team Progress (app/(panel)/team-progress, read-only): counselors and telecallers ranked on their leads
// in a period, by the page's own service. ?from=&to= (YYYY-MM-DD; this month by default) · role=counselor|telecaller|rm_team
export const GET = staffRoute('Team Progress', async ({ ctx, url }) => {
  const t = today()
  const f = param(url, 'from'), tt = param(url, 'to')
  const from = ISO.test(f) ? f : `${t.slice(0, 8)}01`
  const to = ISO.test(tt) && tt >= from ? tt : t
  const role = oneOf(param(url, 'role'), ['counselor', 'telecaller', 'rm_team'] as const) || 'all'
  const rows = await teamProgress(ctx.actor, { from, to, role })
  return plain({ rows, from, to, role, me: ctx.actor.userId })
})
