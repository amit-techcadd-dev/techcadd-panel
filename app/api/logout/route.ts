import { NextResponse } from 'next/server'
import { SESSION_COOKIE } from '@/lib/auth/session'

export const dynamic = 'force-dynamic'

// Used when a session is no longer valid (user deactivated, password changed elsewhere): clear the cookie, go to login.
export async function GET(req: Request) {
  const res = NextResponse.redirect(new URL('/login', req.url))
  res.cookies.delete(SESSION_COOKIE)
  return res
}
