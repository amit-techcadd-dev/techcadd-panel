import { appSessionRoute, AppError } from '@/modules/portal/app-api'
import { signPanelLink } from '@/modules/portal/panel-link'

export const dynamic = 'force-dynamic'

// Staff app: a one-minute link that signs the app's web view in to the full panel. { next? } -> { path }.
export const POST = appSessionRoute(async ({ req, ctx }) => {
  if (ctx.session.role === 'student') throw new AppError(403, 'This is for staff.', 'not_staff')
  const b = (await req.json().catch(() => ({}))) as { next?: unknown }
  const next = typeof b.next === 'string' && b.next.startsWith('/') && !b.next.startsWith('//') ? b.next : '/dashboard'
  return { path: `/api/app/staff/panel-session?t=${encodeURIComponent(await signPanelLink(ctx.session))}&next=${encodeURIComponent(next)}` }
})
