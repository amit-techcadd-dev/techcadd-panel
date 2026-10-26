import { revokeSession } from '@/modules/auth/account'
import { appRoute } from '@/modules/portal/app-api'

export const dynamic = 'force-dynamic'

// Signs this device out: its token stops working at once, even if a copy of it is still around.
export const POST = appRoute(async ({ ctx }) => {
  const { sid, exp } = ctx.session
  if (sid && exp) await revokeSession(sid, new Date(exp * 1000))
}, { allowMustChange: true })
