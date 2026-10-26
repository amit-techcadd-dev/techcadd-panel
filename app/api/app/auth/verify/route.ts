import { clientIpFrom } from '@/lib/client-ip'
import { appPublicRoute, body } from '@/modules/portal/app-api'
import { appVerifyCode } from '@/modules/portal/app-auth'

export const dynamic = 'force-dynamic'

// Two-step sign-in: { challenge, code } -> the token.
export const POST = appPublicRoute(async ({ req }) => {
  const b = await body(req)
  return appVerifyCode(String(b.challenge ?? ''), String(b.code ?? ''), { ip: clientIpFrom(req.headers), userAgent: req.headers.get('user-agent') })
})
