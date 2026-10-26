import { after } from 'next/server'
import { z } from 'zod'
import { clientIpFrom } from '@/lib/client-ip'
import { fillIpGeo } from '@/lib/ip-geo'
import { AppError, appPublicRoute, body } from '@/modules/portal/app-api'
import { appLogin } from '@/modules/portal/app-auth'

export const dynamic = 'force-dynamic'

const input = z.object({ email: z.string().trim().email(), password: z.string().min(1) })

// Student app sign-in: { email, password } -> a token (or, with two-step sign-in on, a challenge for /auth/verify).
export const POST = appPublicRoute(async ({ req }) => {
  const v = input.safeParse(await body(req))
  if (!v.success) throw new AppError(400, 'Enter a valid email and password', 'bad_request')
  const ctx = { ip: clientIpFrom(req.headers), userAgent: req.headers.get('user-agent') }
  after(() => fillIpGeo(ctx.ip))
  return appLogin(v.data.email, v.data.password, ctx)
})
