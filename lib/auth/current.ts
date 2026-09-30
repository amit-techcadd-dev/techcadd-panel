import 'server-only'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { loadUserState } from '@/modules/auth/account'
import type { Actor } from '../db/withTenant'
import { readSession, SESSION_COOKIE, type Session } from './session'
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
 * "act inside" one chosen via the tc_branch cookie (RLS still lets them see everything).
 */
export async function getActor(opts: { allowMustChange?: boolean } = {}): Promise<{ session: Session; actor: Actor; mustChange: boolean }> {
  const session = await requireSession()
  const live = await loadUserState(session.userId)
  if (sessionValidity(session.pwv, live) === 'revoked') redirect('/api/logout')
  const mustChange = live!.mustChange
  if (mustChange && !opts.allowMustChange) throw new Error('Password change required: sign in again and choose a new password')

  let branchId = session.branchId
  if (session.role === 'super_admin') {
    const c = (await cookies()).get(ACTING_BRANCH_COOKIE)?.value
    branchId = c && UUID.test(c) ? c : null
  }
  return { session, mustChange, actor: { userId: session.userId, role: session.role, branchId, personId: session.personId ?? null } }
}
