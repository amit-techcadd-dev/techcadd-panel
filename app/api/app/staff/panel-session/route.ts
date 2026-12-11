import { NextResponse } from 'next/server'
import { appOrigin } from '@/lib/app-url'
import { cookieOptions, SESSION_COOKIE, signSession } from '@/lib/auth/session'
import { httpsRequest } from '@/lib/auth/https-request'
import { sessionValidity } from '@/lib/auth/validity'
import { loadUserState } from '@/modules/auth/account'
import { usePanelLink } from '@/modules/portal/panel-link'

export const dynamic = 'force-dynamic'

// The staff app's web view opens this with a ticket from /api/app/staff/panel-link: a valid ticket becomes the panel's
// own session cookie and the page goes on to `next`; anything else goes to the sign-in page.
// Redirects use the public address (APP_URL): behind the proxy req.url is the container's own http://localhost:3000.
export async function GET(req: Request) {
  const url = new URL(req.url)
  const origin = await appOrigin()
  const s = await usePanelLink(url.searchParams.get('t'))
  const state = s ? await loadUserState(s.userId) : undefined
  if (!s || !state || sessionValidity(s.pwv, state) === 'revoked' || !state.roles.length || state.roles.every((r) => r === 'student')) {
    return NextResponse.redirect(new URL('/login', origin))
  }
  const n = url.searchParams.get('next') ?? '/dashboard'
  const next = n.startsWith('/') && !n.startsWith('//') ? n : '/dashboard'
  const res = NextResponse.redirect(new URL(next, origin))
  res.cookies.set(SESSION_COOKIE, await signSession(s), { ...cookieOptions, secure: await httpsRequest() })
  return res
}
