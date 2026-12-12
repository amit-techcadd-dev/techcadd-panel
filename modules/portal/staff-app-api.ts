// The staff side of the mobile app (app/api/app/staff). Staff sign in on the app's one sign-in screen and get the same
// kind of token as a student (the panel's own signed session, marked `app`), so everything that ends a web sign-in ends
// it too. Each route checks the person's LIVE state exactly as the web panel does (lib/auth/current.ts getActor), only
// lets them into the pages their roles open (lib/panel/modules.ts), and then runs the panel's own services and server
// actions (which read the same Bearer token through getSession), so the app can never do more than the panel allows.
import 'server-only'
import { loadUserState } from '@/modules/auth/account'
import { actingBranch } from '@/lib/auth/acting'
import { can, type Action, type Resource } from '@/lib/auth/permissions'
import { primaryRole, readBearer, type Session } from '@/lib/auth/session'
import { sessionValidity } from '@/lib/auth/validity'
import type { Actor } from '@/lib/db/withTenant'
import { MODULES, type ModuleKey } from '@/lib/panel/modules'
import { AppError } from './app-api'
import { userMessage } from '@/lib/errors'

const SIGN_IN_AGAIN = 'Your sign-in has ended. Sign in again.'

export type StaffCtx = {
  session: Session; actor: Actor; ok: (a: Action, r: Resource) => boolean; modules: ModuleKey[]
  isSuper: boolean; branches: { id: string; code: string; name: string }[]
}

/** The signed-in staff member, checked against their CURRENT state. `branch`: a branch they picked in the app. */
export async function staffAuth(req: Request): Promise<StaffCtx> {
  const session = await readBearer(req.headers.get('authorization'))
  if (!session) throw new AppError(401, SIGN_IN_AGAIN, 'unauthorized')
  const state = await loadUserState(session.userId, session.sid)
  if (sessionValidity(session.pwv, state) === 'revoked' || !state?.roles.length || !state.branchActive) throw new AppError(401, SIGN_IN_AGAIN, 'unauthorized')
  const role = primaryRole(state.roles)
  if (role === 'student') throw new AppError(403, 'This is for staff.', 'not_staff')
  if (state.mustChange) throw new AppError(403, 'Choose a new password first', 'must_change_password')
  const picked = req.headers.get('x-branch') ?? undefined
  const { branchId, ownOnly } = actingBranch(state, role, picked)
  if (role !== 'super_admin' && role !== 'b2b_partner' && role !== 'campus_contact' && !branchId && !state.branchFree) throw new AppError(401, SIGN_IN_AGAIN, 'unauthorized')
  const actor: Actor = { userId: session.userId, role, roles: state.roles, perms: state.perms, branchId, personId: null, ownOnly, onlineBranches: state.onlineBranches }
  const ok = (a: Action, r: Resource) => can(actor, a, r)
  const modules = role === 'b2b_partner' || role === 'campus_contact' ? [] : MODULES.filter((m) => m.allowed(ok) && (!m.headOffice || role === 'super_admin')).map((m) => m.key)
  return { session, actor, ok, modules, isSuper: role === 'super_admin', branches: state.branches.map((b) => ({ id: b.id, code: b.code, name: b.name })) }
}

const json = (status: number, body: unknown) => Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })

type Handler<P> = (a: { req: Request; ctx: StaffCtx; params: P; url: URL }) => Promise<unknown>

/** A route for signed-in staff who may open `page` in the panel. Returns `{ ok, data }` or `{ ok: false, error, code }`. */
export function staffRoute<P = Record<string, never>>(page: ModuleKey | null, fn: Handler<P>) {
  return async (req: Request, route: { params: Promise<P> }) => {
    try {
      const ctx = await staffAuth(req)
      if (page && !ctx.modules.includes(page)) throw new AppError(403, 'Your role does not open this page.', 'forbidden')
      const data = await fn({ req, ctx, params: await route.params, url: new URL(req.url) })
      return data instanceof Response ? data : json(200, { ok: true, data: data ?? null })
    } catch (e) {
      if (e instanceof AppError) return json(e.status, { ok: false, error: e.message, ...(e.code ? { code: e.code } : {}) })
      return json(400, { ok: false, error: userMessage(e, 'Something went wrong. Please try again.', 'app.staff.error') })
    }
  }
}

/** Dates and other values made plain JSON (as the panel pages do before handing data to the browser). */
export const plain = <T,>(v: T): T => JSON.parse(JSON.stringify(v))

/** The panel pages that open a lead (its card, edit, follow-up, status…): the lead lists, the enquiry pages, and the
 * pages that list leads (overdues, website forms, B2B). What may be done to it is still checked by the panel's own
 * actions and the database's row rules, exactly as on the web. */
export const LEAD_PAGES = ['My Leads', 'Leads', 'Enquiry', 'Enquiry Update', 'Overdues', 'Web Leads', 'B2B Partners'] as const satisfies readonly ModuleKey[]
export const opensLeads = (modules: ModuleKey[]) => LEAD_PAGES.some((p) => modules.includes(p))
