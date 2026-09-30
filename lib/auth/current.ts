import 'server-only'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import type { Actor } from '../db/withTenant'
import { readSession, SESSION_COOKIE, type Session } from './session'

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
 * The actor for tenant queries. Branch staff are pinned to their own branch by the session.
 * A super admin has no home branch, so they "act inside" one chosen via the tc_branch cookie
 * (RLS still lets them see everything; this only decides which branch new records belong to).
 */
export async function getActor(): Promise<{ session: Session; actor: Actor }> {
  const session = await requireSession()
  let branchId = session.branchId
  if (session.role === 'super_admin') {
    const c = (await cookies()).get(ACTING_BRANCH_COOKIE)?.value
    branchId = c && UUID.test(c) ? c : null
  }
  return { session, actor: { userId: session.userId, role: session.role, branchId, personId: session.personId ?? null } }
}
