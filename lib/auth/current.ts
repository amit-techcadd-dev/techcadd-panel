import 'server-only'
import { cookies, headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { loadUserState, type WorkBranch } from '@/modules/auth/account'
import type { Actor } from '../db/withTenant'
import { actingBranch } from './acting'
import { primaryRole, readBearer, readSession, SESSION_COOKIE, type Session } from './session'
import { sessionValidity } from './validity'

export const ACTING_BRANCH_COOKIE = 'tc_branch'

/** The browser's session cookie, or (student mobile app, app/api/app) a Bearer token issued to the app. */
export async function getSession(): Promise<Session | null> {
  return (await readSession((await cookies()).get(SESSION_COOKIE)?.value)) ?? readBearer((await headers()).get('authorization'))
}

export async function requireSession(): Promise<Session> {
  const s = await getSession()
  if (!s) redirect('/login')
  return s
}

/**
 * The actor for tenant queries, checked against the user's CURRENT state on every call:
 *  - deactivated / deleted user, or a password changed after this session was issued -> signed out at once;
 *  - a user who must choose a new password can do nothing else until they have (unless allowMustChange).
 * Branch staff work in their CURRENT home branch (read live, not from the session). A super admin has no home branch, so they
 * "act inside" one chosen via the tc_branch cookie (RLS still lets them see everything). Staff who serve several
 * branches use the same cookie to pick which of THEIR branches they are working in; anything else falls back to home.
 */
export async function getActor(opts: { allowMustChange?: boolean } = {}): Promise<{ session: Session; actor: Actor; mustChange: boolean; myBranches: WorkBranch[] }> {
  const session = await requireSession()
  const state = await loadUserState(session.userId, session.sid)
  if (sessionValidity(session.pwv, state) === 'revoked' || !state?.roles.length || !state.branchActive) redirect('/api/logout')
  const mustChange = state!.mustChange
  if (mustChange && !opts.allowMustChange) throw new Error('Password change required: sign in again and choose a new password')

  const roles = state!.roles
  const role = primaryRole(roles) // from the LIVE roles: granting or removing super admin applies at once
  // the branch from the LIVE state: a move by head office applies at once, not when the session runs out
  // the branch picked in the switcher: the cookie on the web, the X-Branch header from the staff app (checked the same way)
  const picked = (await cookies()).get(ACTING_BRANCH_COOKIE)?.value ?? (session.app ? (await headers()).get('x-branch') ?? undefined : undefined)
  const { branchId, ownOnly } = actingBranch(state!, role, picked)
  if (role !== 'super_admin' && role !== 'b2b_partner' && role !== 'campus_contact' && !branchId && !state!.branchFree) redirect('/api/logout') // a staff role needs a home branch (a partner, a college contact or a role working without a branch has none)
  // the session's own branch fields are as old as the sign-in: hand on the live ones
  const live = { branchId: role === 'super_admin' ? session.branchId : state!.homeBranchId, branchName: role === 'super_admin' ? session.branchName : state!.branches.find((b) => b.id === state!.homeBranchId)?.name ?? null }
  return { session: { ...session, ...live, role, roles }, mustChange, myBranches: state!.branches, actor: { userId: session.userId, role, roles, perms: state!.perms, branchId, personId: session.personId ?? null, ownOnly, onlineBranches: state!.onlineBranches } }
}
