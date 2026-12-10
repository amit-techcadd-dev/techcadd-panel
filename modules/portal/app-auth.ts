// Signing in to the student app. The same rules as the web sign-in (app/login/actions.ts): the lockout ladder,
// blocked IPs and the sign-in log come from login(); two-step sign-in by e-mail works the same way, with the pending
// step handed to the app as a short-lived `challenge` token instead of a cookie.
import 'server-only'
import { audit } from '@/lib/audit'
import { APP_MAX_AGE_SECONDS, signSession, type Session } from '@/lib/auth/session'
import { withSystem } from '@/lib/db/withTenant'
import { clearLimit, limitReached, underLimit } from '@/lib/redis'
import { loadUserState } from '@/modules/auth/account'
import { tabletLoginCheck } from '@/modules/hr/face'
import { logAttempt, type Ctx } from '@/modules/auth/guard'
import { login } from '@/modules/auth/login'
import { CODE_MINUTES, codeMatches, maskEmail, newCode, readChallenge, sendCode, signChallenge } from '@/modules/auth/two-factor'
import { AppError } from './app-api'

export type AppSignIn =
  | { token: string; expiresAt: string; mustChangePassword: boolean; kind: 'student' | 'staff'; user: { name: string; email: string; branch: string | null } }
  | { twoFactor: true; challenge: string; sentTo: string }

/** The app's token for a session, with when it runs out. */
export async function issueAppToken(s: Session) {
  const token = await signSession({ ...s, app: true })
  return { token, expiresAt: new Date(Date.now() + APP_MAX_AGE_SECONDS * 1000).toISOString() }
}

async function signedIn(s: Session): Promise<AppSignIn> {
  const state = await loadUserState(s.userId)
  return { ...(await issueAppToken(s)), mustChangePassword: !!state?.mustChange, kind: s.role === 'student' ? 'student' : 'staff', user: { name: s.name, email: s.email, branch: s.branchName } }
}

export async function appLogin(email: string, password: string, ctx: Ctx): Promise<AppSignIn> {
  // One sign-in screen in the app for everyone, students and staff (`kind` in the answer says which). Someone with both
  // a staff and a student login whose password fits both gets the student one here.
  let res = await login(email, password, ctx, null)
  if (!res.ok && res.choose) res = await login(email, password, ctx, 'student')
  if (!res.ok) throw new AppError(401, res.error, 'sign_in_failed')
  const s = res.session
  // B2B partners and college contacts have their own portals on the website, not the app (said only after the password was right)
  if (s.role === 'b2b_partner' || s.role === 'campus_contact') throw new AppError(403, 'Partners and colleges sign in on the website: open admission.techcadd.com in your browser.', 'partner_portal')
  // a branch tablet's own login works only on that tablet (said only after the password was right)
  if (s.role !== 'student') {
    const tablet = await withSystem((sys) => tabletLoginCheck(sys, s.userId, null))
    if (tablet && tablet !== 'ok') throw new AppError(403, 'This login works only on its branch tablet.', 'tablet_only')
  }
  if (!res.twoFactor) return signedIn(s)
  if (!(await underLimit(`2fa:send:${s.userId}`, 5, 15 * 60))) throw new AppError(429, 'Too many codes requested. Try again in 15 minutes.', 'rate_limited')
  const code = newCode()
  if (!(await sendCode({ id: s.userId, email: s.email, name: s.name }, code, 'login'))) throw new AppError(502, 'We could not e-mail your verification code. Try again, or ask the office.')
  return { twoFactor: true, challenge: await signChallenge({ userId: s.userId, email: s.email, purpose: 'login', code, session: s }), sentTo: maskEmail(s.email) }
}

const EXPIRED = 'This code has expired. Sign in again.'
const WRONG_CODES_PER_DAY = 20
const TOO_MANY_TODAY = 'Too many wrong codes today. Try again tomorrow, or ask the office.'

/** Second step of a two-step sign-in: the e-mailed code starts the session (limits as on the web). */
export async function appVerifyCode(challenge: string, code: string, ctx: Ctx): Promise<AppSignIn> {
  const c = await readChallenge(challenge, 'login')
  if (!c?.session) throw new AppError(401, EXPIRED, 'challenge_expired')
  if (await limitReached(`2fa:wrong:${c.userId}`, WRONG_CODES_PER_DAY)) throw new AppError(429, TOO_MANY_TODAY, 'rate_limited')
  if (!(await underLimit(`2fa:try:${c.userId}`, 6, CODE_MINUTES * 60))) throw new AppError(429, 'Too many wrong codes. Sign in again in 10 minutes.', 'rate_limited')
  if (!codeMatches(c, code)) {
    await logAttempt({ email: c.email, userId: c.userId, result: 'two_factor_wrong', ...ctx })
    if (!(await underLimit(`2fa:wrong:${c.userId}`, WRONG_CODES_PER_DAY, 24 * 3600))) throw new AppError(429, TOO_MANY_TODAY, 'rate_limited')
    throw new AppError(400, 'That code is not correct', 'wrong_code')
  }
  // a code starts one session only
  if (!(await underLimit(`2fa:used:${c.ch}`, 1, CODE_MINUTES * 60))) throw new AppError(401, EXPIRED, 'challenge_expired')
  if (c.session.role !== 'student') {
    const tablet = await withSystem((sys) => tabletLoginCheck(sys, c.userId, null))
    if (tablet && tablet !== 'ok') throw new AppError(403, 'This login works only on its branch tablet.', 'tablet_only')
  }
  await clearLimit(`2fa:try:${c.userId}`)
  await logAttempt({ email: c.email, userId: c.userId, result: 'success', ...ctx })
  await withSystem((tx) => audit(tx, { userId: c.userId, role: c.session!.role, branchId: c.session!.branchId }, { action: 'login', entity: 'user', entityId: c.userId, ip: ctx.ip ?? undefined }))
  return signedIn(c.session)
}

/** A new code for a pending two-step sign-in. */
export async function appResendCode(challenge: string) {
  const c = await readChallenge(challenge, 'login')
  if (!c?.session) throw new AppError(401, EXPIRED, 'challenge_expired')
  if (!(await underLimit(`2fa:send:${c.userId}`, 5, 15 * 60))) throw new AppError(429, 'Too many codes requested. Try again in 15 minutes.', 'rate_limited')
  const code = newCode()
  if (!(await sendCode({ id: c.userId, email: c.email, name: c.session.name }, code, 'login'))) throw new AppError(502, 'We could not e-mail the code. Try again.')
  return { challenge: await signChallenge({ userId: c.userId, email: c.email, purpose: 'login', code, session: c.session }), sentTo: maskEmail(c.email) }
}
