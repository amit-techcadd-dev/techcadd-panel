import { appSessionRoute, body } from '@/modules/portal/app-api'
import { getPrefs, setPrefs } from '@/modules/notifications/push'

export const dynamic = 'force-dynamic'

// What this person wants on their phone: { alerts, attendance, classes } (each on unless turned off).
export const GET = appSessionRoute(async ({ ctx }) => getPrefs(ctx.session.userId))

export const POST = appSessionRoute(async ({ req, ctx }) => {
  const b = await body(req)
  return setPrefs(ctx.session.userId, { alerts: b.alerts as boolean | undefined, attendance: b.attendance as boolean | undefined, classes: b.classes as boolean | undefined })
})
