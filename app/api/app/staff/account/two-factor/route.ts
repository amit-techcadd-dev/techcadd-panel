import { clientIpFrom } from '@/lib/client-ip'
import { clearLimit, underLimit } from '@/lib/redis'
import { loadProfile, setTwoFactor } from '@/modules/auth/account'
import { CODE_MINUTES, codeMatches, newCode, readChallenge, sendCode, signChallenge } from '@/modules/auth/two-factor'
import { AppError, body } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → My account → two-step sign-in, as the panel's (app/actions.ts startTwoFactorAction and the rest), with
// the pending step handed to the app as `challenge` instead of a cookie:
//   { step: 'start' }                       -> a code is e-mailed; returns { challenge }
//   { step: 'confirm', challenge, code }    -> switched on
//   { step: 'off', password }               -> switched off
export const POST = staffRoute(null, async ({ req, ctx }) => {
  const b = await body(req)
  const userId = ctx.session.userId
  const ip = clientIpFrom(req.headers) ?? undefined
  if (b.step === 'start') {
    const p = await loadProfile(userId)
    if (!p) throw new AppError(400, 'Account not available')
    if (!(await underLimit(`2fa:send:${userId}`, 5, 15 * 60))) throw new AppError(429, 'Too many codes requested. Try again in 15 minutes.')
    const code = newCode()
    if (!(await sendCode({ id: userId, email: p.email, name: p.name }, code, 'enable')))
      throw new AppError(400, 'We could not e-mail the code, so two-step sign-in was not turned on. Ask your administrator to check the mail settings.')
    return { challenge: await signChallenge({ userId, email: p.email, purpose: 'enable', code }) }
  }
  if (b.step === 'confirm') {
    const c = await readChallenge(String(b.challenge ?? ''), 'enable')
    if (!c || c.userId !== userId) throw new AppError(400, 'This code has expired. Send a new one.')
    if (!(await underLimit(`2fa:try:${userId}`, 6, CODE_MINUTES * 60))) throw new AppError(429, 'Too many wrong codes. Try again in 10 minutes.')
    if (!codeMatches(c, String(b.code ?? ''))) throw new AppError(400, 'That code is not correct')
    await clearLimit(`2fa:try:${userId}`)
    const r = await setTwoFactor(userId, true, { ip })
    if (!r.ok) throw new AppError(400, r.error)
    return { on: true }
  }
  if (b.step === 'off') {
    if (!(await underLimit(`2fa:off:${userId}`, 8, 15 * 60))) throw new AppError(429, 'Too many attempts. Try again in 15 minutes.')
    const r = await setTwoFactor(userId, false, { password: String(b.password ?? ''), ip })
    if (!r.ok) throw new AppError(400, r.error)
    await clearLimit(`2fa:off:${userId}`)
    return { on: false }
  }
  throw new AppError(400, 'Unknown step', 'bad_request')
})
