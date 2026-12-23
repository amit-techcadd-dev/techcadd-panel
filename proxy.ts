import { NextResponse, type NextRequest } from 'next/server'
import { readSession, SESSION_COOKIE } from '@/lib/auth/session'
import { maintenance, OPEN_IN_MAINTENANCE } from '@/lib/maintenance'

// Content Security Policy, fresh for every page: only scripts carrying this request's nonce run (Next.js puts it on its
// own scripts), so a script slipped into a page by an attacker would not. Inline style attributes stay allowed (the UI
// uses them; they cannot run code). 'wasm-unsafe-eval' lets the photo check on the registration page run its face
// detector (WebAssembly, served from this origin); dev mode (React refresh) also needs 'unsafe-eval' and a websocket.
function csp(nonce: string) {
  const dev = process.env.NODE_ENV !== 'production'
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' 'wasm-unsafe-eval'${dev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self'${dev ? ' ws: wss:' : ''}`,
    "worker-src 'self'", // the service worker (public/sw.js) that makes the panel installable
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ')
}

/** Continues to the page with the nonce'd policy on both the request (Next.js reads the nonce from it) and the response. */
function withCsp(req: NextRequest, res?: (headers: Headers) => NextResponse) {
  const nonce = btoa(crypto.randomUUID())
  const policy = csp(nonce)
  const headers = new Headers(req.headers)
  headers.set('x-nonce', nonce)
  headers.set('Content-Security-Policy', policy)
  const out = res ? res(headers) : NextResponse.next({ request: { headers } })
  out.headers.set('Content-Security-Policy', policy)
  return out
}

// Route guard: everything except /login, /login/* (forgot / reset password), /support (public help page), /student-guide (public how-to for students), /verify/* (public certificate check),
// /e/* (public event sign-up and event certificates), /join/* (one-time registration links), /refer/* (B2B partners' lead and registration forms),
// /tablet (a branch tablet asks to be one), webhooks, the student app's API (app/api/app: Bearer tokens, checked by each route) and static assets needs a valid session.
export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl
  if (pathname === '/manifest.webmanifest' || pathname === '/sw.js') return NextResponse.next() // installing the panel as an app: no data in them
  if (pathname === '/app') return withCsp(req) // Get the app: how to install the panel from the browser (public, no data)
  if (pathname.startsWith('/guides/')) return NextResponse.next() // the how-to PDFs, linked from e-mails: no data in them
  if (pathname === '/verify' || pathname.startsWith('/verify/')) return withCsp(req) // public certificate and receipt checks, and the search
  // Maintenance mode (Settings → Maintenance): everyone but head office sees the maintenance page, the student app gets
  // "under maintenance"; certificate checks (above), signing in and the page itself keep working.
  const m = await maintenance()
  if (m.on && !OPEN_IN_MAINTENANCE(pathname)) {
    const who = await readSession(req.cookies.get(SESSION_COOKIE)?.value)
    if (who?.role !== 'super_admin') {
      if (pathname.startsWith('/api/')) return NextResponse.json({ ok: false, error: 'The panel is under maintenance. Please try again later.', maintenance: true, until: m.until }, { status: 503, headers: { 'Retry-After': '600' } })
      return withCsp(req, (headers) => NextResponse.rewrite(new URL('/maintenance', req.url), { request: { headers }, status: 503 }))
    }
  }
  if (pathname === '/maintenance') return withCsp(req) // public: what everyone sees during maintenance (it sends them home when off)
  if (pathname.startsWith('/api/app/')) return NextResponse.next() // the student app's API: its own Bearer tokens, checked by each route
  if (pathname.startsWith('/e/')) return withCsp(req) // public event sign-up (seminars, workshops) and event certificates
  if (pathname.startsWith('/join/')) return withCsp(req) // a one-time registration link: the student fills in their details
  if (pathname.startsWith('/refer/')) return withCsp(req) // a B2B partner's own links: their lead form and registration form
  if (pathname === '/tablet') return withCsp(req) // a branch tablet asks head office to accept it (its name and branch only)
  if (pathname === '/campus/signup') return withCsp(req) // the open sign-up link of college TPOs and staff (head office verifies them)
  const session = await readSession(req.cookies.get(SESSION_COOKIE)?.value)
  if (pathname === '/login') return session ? NextResponse.redirect(new URL('/', req.url)) : withCsp(req)
  if (pathname.startsWith('/login/') || pathname === '/support' || pathname === '/student-guide') return withCsp(req) // the public home page and the Student guide
  // Visitors who are not signed in get the public landing page at the home address.
  if (!session && pathname === '/') return withCsp(req, (headers) => NextResponse.rewrite(new URL('/support', req.url), { request: { headers } }))
  if (!session) return NextResponse.redirect(new URL('/login', req.url))
  // Uploaded files (documents, payment slips, notes, syllabus files) are not pages: they get a sandbox and nothing may
  // load or run, so even a file that slipped past the upload checks cannot act on this site.
  // A partner's fee sheet (only ever a PDF or a .docx, checked on upload): the portal shows the PDF on its page, so it may
  // be framed by this site; nothing else may load from it.
  if (/^\/b2b-files\/fee-sheet\/[^/]+\/?$/.test(pathname)) {
    const out = NextResponse.next()
    out.headers.set('Content-Security-Policy', "default-src 'none'; frame-ancestors 'self'")
    return out
  }
  if (UPLOADED_FILE.test(pathname)) {
    const out = NextResponse.next()
    out.headers.set('Content-Security-Policy', "sandbox; default-src 'none'; img-src 'self'; style-src 'unsafe-inline'")
    return out
  }
  return withCsp(req)
}
const UPLOADED_FILE = /^\/(documents\/[^/]+|expense-files\/[^/]+|hr-photos\/[^/]+|hr-files\/[^/]+|task-files\/[^/]+|b2b-files\/payout\/[^/]+|campus-files\/[^/]+|receipts\/[^/]+\/slip\/[^/]+|api\/notes\/[^/]+|api\/syllabus\/[^/]+)\/?$/

export const config = {
  matcher: ['/((?!_next/|api/health|api/jobs/|api/webhooks/|api/v1/|favicon|icon|apple-icon|placeholder|.*\\.(?:png|jpg|svg|ico|webp)$).*)'],
}
