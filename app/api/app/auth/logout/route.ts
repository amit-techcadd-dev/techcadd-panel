import { revokeSession } from '@/modules/auth/account'
import { appSessionRoute } from '@/modules/portal/app-api'

export const dynamic = 'force-dynamic'

// Signs this device out (student or staff): its token stops working at once, even if a copy of it is still around.
export const POST = appSessionRoute(async ({ ctx }) => {
  const { sid, exp } = ctx.session
  if (sid && exp) await revokeSession(sid, new Date(exp * 1000))
})
