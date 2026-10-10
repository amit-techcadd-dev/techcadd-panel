import { NextResponse, type NextRequest } from 'next/server'
import { readSession, SESSION_COOKIE } from '@/lib/auth/session'

// Route guard: everything except /login, /login/* (forgot / reset password), /support (public help page), /verify/* (public certificate check),
// webhooks and static assets needs a valid session.
export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl
  const session = await readSession(req.cookies.get(SESSION_COOKIE)?.value)
  if (pathname === '/login') return session ? NextResponse.redirect(new URL('/', req.url)) : NextResponse.next()
  if (pathname.startsWith('/login/') || pathname === '/support') return NextResponse.next()
  // Visitors who are not signed in get the public landing page at the home address.
  if (!session && pathname === '/') return NextResponse.rewrite(new URL('/support', req.url))
  if (!session) return NextResponse.redirect(new URL('/login', req.url))
  return NextResponse.next()
}

export const config = {
  matcher: ['/((?!_next/|verify/|api/health|api/jobs/|api/webhooks/|api/v1/|favicon|icon|apple-icon|placeholder|.*\\.(?:png|jpg|svg|ico|webp)$).*)'],
}
