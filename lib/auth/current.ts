import 'server-only'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { loadUserState, type WorkBranch } from '@/modules/auth/account'
import type { Actor } from '../db/withTenant'
import { primaryRole, readSession, SESSION_COOKIE, type Session } from './session'
import { sessionValidity } from './validity'

export const ACTING_BRANCH_COOKIE = 'tc_branch'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function getSession(): Promise<Session | null> {
  return readSession((await cookies()).get(SESSION_COOKIE)?.value)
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
 * Branch staff are pinned to their own branch by the session. A super admin has no home branch, so they
 * "act inside" one chosen via the tc_branch cookie (RLS still lets them see everything). Staff who serve several
 * branches use the same cookie to pick which of THEIR branches they are working in; anything else falls back to home.
 */
export async function getActor(opts: { allowMustChange?: boolean } = {}): Promise<{ session: Session; actor: Actor; mustChange: boolean; myBranches: WorkBranch[] }> {
  const session = await requireSession()
  const state = await loadUserState(session.userId)
  if (sessionValidity(session.pwv, state) === 'revoked' || !state?.roles.length || !state.branchActive) redirect('/api/logout')
  const mustChange = state!.mustChange
  if (mustChange && !opts.allowMustChange) throw new Error('Password change required: sign in again and choose a new password')

  const roles = state!.roles
  const role = primaryRole(roles) // from the LIVE roles: granting or removing super admin applies at once
  // the LIVE home branch (a move by head office applies at once, not when the session runs out)
  let branchId = state!.homeBranchId ?? session.branchId
  if (role === 'super_admin') {
    const c = (await cookies()).get(ACTING_BRANCH_COOKIE)?.value
    branchId = c && UUID.test(c) ? c : null
  } else if (!branchId) {
    redirect('/api/logout') // a staff role needs a home branch
  } else if (state!.branches.length > 1) {
    const c = (await cookies()).get(ACTING_BRANCH_COOKIE)?.value
    if (c && state!.branches.some((b) => b.id === c)) branchId = c
  }
  // in a second branch shared for their own work only, the database shows them only their own work (app.own_only)
  const ownOnly = role !== 'super_admin' && !!branchId && branchId !== state!.homeBranchId && state!.branches.find((b) => b.id === branchId)?.access === 'own'
  return { session: { ...session, role, roles }, mustChange, myBranches: state!.branches, actor: { userId: session.userId, role, roles, perms: state!.perms, branchId, personId: session.personId ?? null, ownOnly } }
}
