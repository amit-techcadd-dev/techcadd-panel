// The student mobile app's API (app/api/app). The app signs in with e-mail and password and gets a token, sent back
// on every call as `Authorization: Bearer <token>` (no cookies). The token is the panel's own signed session, marked
// `app`, so everything that ends a web sign-in ends it too: signing out, a password change, a deactivated login or a
// closed branch. Students and staff both get one: these routes (appRoute) are the student's, staff routes are in
// staff-app-api.ts. Each route then runs the same services as the web portal, under the student
// database rule, so the app can never reach more than the portal shows.
import 'server-only'
import { loadUserState } from '@/modules/auth/account'
import { primaryRole, readBearer, type Session } from '@/lib/auth/session'
import { sessionValidity } from '@/lib/auth/validity'
import type { Actor } from '@/lib/db/withTenant'
import { userMessage } from '@/lib/errors'

/** An error with its HTTP status and a stable `code` the app can act on (e.g. send the student back to sign-in). */
export class AppError extends Error {
  constructor(public status: number, message: string, public code?: string) { super(message) }
}

export type AppCtx = { session: Session & { exp?: number }; actor: Actor; mustChange: boolean }

const SIGN_IN_AGAIN = 'Your sign-in has ended. Sign in again.'

/** The signed-in student, checked against their CURRENT state (as getActor does for the web). */
export async function appAuth(req: Request, opts: { allowMustChange?: boolean } = {}): Promise<AppCtx> {
  const session = await readBearer(req.headers.get('authorization'))
  if (!session) throw new AppError(401, SIGN_IN_AGAIN, 'unauthorized')
  const state = await loadUserState(session.userId, session.sid)
  if (sessionValidity(session.pwv, state) === 'revoked' || !state?.roles.length || !state.branchActive || !state.homeBranchId) throw new AppError(401, SIGN_IN_AGAIN, 'unauthorized')
  const role = primaryRole(state.roles)
  if (role !== 'student' || !session.personId) throw new AppError(403, 'The app is for students. Staff use the web panel.', 'not_student')
  if (state.mustChange && !opts.allowMustChange) throw new AppError(403, 'Choose a new password first', 'must_change_password')
  return {
    session, mustChange: state.mustChange,
    actor: { userId: session.userId, role, roles: state.roles, perms: state.perms, branchId: state.homeBranchId, personId: session.personId, ownOnly: false, onlineBranches: state.onlineBranches },
  }
}

const json = (status: number, body: unknown) => Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })

function fail(e: unknown) {
  if (e instanceof AppError) return json(e.status, { ok: false, error: e.message, ...(e.code ? { code: e.code } : {}) })
  return json(400, { ok: false, error: userMessage(e, 'Something went wrong. Please try again.', 'app.error') })
}

type Handler<P, C> = (a: { req: Request; ctx: C; params: P }) => Promise<unknown>

/** A route for a signed-in student. Returns `{ ok: true, data }`, or `{ ok: false, error, code? }` with a 4xx status. */
export function appRoute<P = Record<string, never>>(fn: Handler<P, AppCtx>, opts: { allowMustChange?: boolean } = {}) {
  return async (req: Request, route: { params: Promise<P> }) => {
    try {
      const ctx = await appAuth(req, opts)
      const data = await fn({ req, ctx, params: await route.params })
      return data instanceof Response ? data : json(200, { ok: true, data: data ?? null })
    } catch (e) { return fail(e) }
  }
}

/** A route for any signed-in app user, student or staff (signing out, changing the password): only the token's
 * own validity is checked, so it also works while a first-time password must still be chosen. */
export function appSessionRoute(fn: Handler<Record<string, never>, { session: Session & { exp?: number } }>) {
  return async (req: Request) => {
    try {
      const session = await readBearer(req.headers.get('authorization'))
      if (!session) throw new AppError(401, SIGN_IN_AGAIN, 'unauthorized')
      const state = await loadUserState(session.userId, session.sid)
      if (sessionValidity(session.pwv, state) === 'revoked' || !state?.roles.length) throw new AppError(401, SIGN_IN_AGAIN, 'unauthorized')
      const data = await fn({ req, ctx: { session }, params: {} })
      return data instanceof Response ? data : json(200, { ok: true, data: data ?? null })
    } catch (e) { return fail(e) }
  }
}

/** A route used before signing in (sign-in, two-step code, forgotten password). */
export function appPublicRoute(fn: Handler<Record<string, never>, null>) {
  return async (req: Request) => {
    try { return json(200, { ok: true, data: (await fn({ req, ctx: null, params: {} })) ?? null }) } catch (e) { return fail(e) }
  }
}

/** The request's JSON body (an object), or a 400. */
export async function body(req: Request): Promise<Record<string, unknown>> {
  const b = await req.json().catch(() => null)
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw new AppError(400, 'Send the details as a JSON object', 'bad_request')
  return b as Record<string, unknown>
}

/** A server action's result (app/actions.ts) as data, or its error as a 400: the app runs the very same actions as the portal. */
export function unwrap<T>(r: { ok: true; data?: T } | { ok: false; error: string }): T | undefined {
  if (!r.ok) throw new AppError(400, r.error)
  return r.data
}

/** A stored file, sent to the app as it is (never run or shown as a page). */
export function fileResponse(f: { data: Buffer | Uint8Array; mime: string; fileName: string }, download = true) {
  return new Response(new Uint8Array(f.data), {
    headers: {
      'Content-Type': f.mime,
      'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(f.fileName)}`,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "sandbox; default-src 'none'",
      'Cache-Control': 'private, no-store',
    },
  })
}
