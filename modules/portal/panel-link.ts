// The staff app's "Open full panel": the app's web view becomes signed in to the panel without asking for the password
// again. The app (with its token) asks for a link; the link carries a one-minute, single-use ticket that the panel
// swaps for its normal session cookie. The ticket is signed with its own key, so it can never pass for a session.
import 'server-only'
import { createHmac, randomUUID } from 'crypto'
import { jwtVerify, SignJWT } from 'jose'
import { serverSecret } from '@/lib/auth/secret'
import type { Session } from '@/lib/auth/session'
import { underLimit } from '@/lib/redis'

const key = () => createHmac('sha256', serverSecret('AUTH_SECRET')).update('panel-link').digest()

export async function signPanelLink(s: Session): Promise<string> {
  const { iat: _i, exp: _e, app: _a, sid: _s, ...session } = s as Session & { iat?: number; exp?: number }
  return new SignJWT({ session, purpose: 'panel-link' }).setProtectedHeader({ alg: 'HS256' }).setJti(randomUUID()).setIssuedAt().setExpirationTime('60s').sign(key())
}

/** The session in a ticket, once: a ticket already used (or not ours, or older than a minute) gives null. */
export async function usePanelLink(token: string | null): Promise<Session | null> {
  if (!token) return null
  try {
    const { payload } = await jwtVerify(token, key(), { algorithms: ['HS256'] })
    if (payload.purpose !== 'panel-link' || !payload.jti || !payload.session) return null
    if (!(await underLimit(`panel-link:${payload.jti}`, 1, 120))) return null
    return payload.session as Session
  } catch { return null }
}
