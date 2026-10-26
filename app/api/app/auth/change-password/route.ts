import { clientIpFrom } from '@/lib/client-ip'
import { changeOwnPassword } from '@/modules/auth/account'
import { AppError, appRoute, body } from '@/modules/portal/app-api'
import { issueAppToken } from '@/modules/portal/app-auth'

export const dynamic = 'force-dynamic'

// { current, next } -> a new token. Also the only call allowed while a first-time password must be changed.
// Every other sign-in of this student (web and app) ends; this device carries on with the new token.
export const POST = appRoute(async ({ req, ctx }) => {
  const b = await body(req)
  const r = await changeOwnPassword(ctx.session.userId, String(b.current ?? ''), String(b.next ?? ''), clientIpFrom(req.headers) ?? undefined)
  if (!r.ok) throw new AppError(400, r.error)
  const { iat: _iat, exp: _exp, ...rest } = ctx.session as typeof ctx.session & { iat?: number }
  return issueAppToken({ ...rest, pwv: r.pwv })
}, { allowMustChange: true })
