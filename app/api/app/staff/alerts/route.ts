import { withTenant } from '@/lib/db/withTenant'
import { myAlerts } from '@/modules/home/service'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → the bell: what is waiting for this person (the panel's top-bar bell, modules/home/service.ts myAlerts),
// each with the panel page that deals with it (the app opens its own screen for it, or the panel).
export const GET = staffRoute(null, async ({ ctx }) => {
  const alerts = await withTenant(ctx.actor, (tx) => myAlerts(tx, ctx.actor))
  // only the pages this person opens (a count with no page they can reach is still shown, without a link)
  return alerts.map((a) => ({ ...a, goTo: ctx.modules.includes(a.goTo as never) ? a.goTo : null }))
})
