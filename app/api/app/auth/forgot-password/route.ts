import { after } from 'next/server'
import { z } from 'zod'
import { appOrigin } from '@/lib/app-url'
import { clientIpFrom } from '@/lib/client-ip'
import { resetRequestAllowed, sendResetLink } from '@/modules/auth/reset'
import { AppError, appPublicRoute, body } from '@/modules/portal/app-api'

export const dynamic = 'force-dynamic'

// { email } -> a reset link is mailed (the answer is the same whether or not the account exists).
export const POST = appPublicRoute(async ({ req }) => {
  const v = z.string().trim().toLowerCase().email().safeParse((await body(req)).email)
  if (!v.success) throw new AppError(400, 'Enter a valid email', 'bad_request')
  const ip = clientIpFrom(req.headers) ?? undefined
  if (!(await resetRequestAllowed(v.data, ip))) throw new AppError(429, 'Too many requests. Try again in 15 minutes.', 'rate_limited')
  const origin = await appOrigin()
  after(() => sendResetLink(v.data, origin, ip))
  return { sent: true }
})
