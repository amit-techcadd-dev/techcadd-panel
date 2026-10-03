// Password lifecycle. Uses withSystem because it must work before/without a normal tenant context
// (e.g. a user who is forced to change password is otherwise locked out of every business action).
import { and, eq } from 'drizzle-orm'
import { audit } from '@/lib/audit'
import { hashPassword, verifyPassword } from '@/lib/auth/password'
import { ALL_PERMS } from '@/lib/auth/permissions'
import { passwordProblem, type UserState } from '@/lib/auth/validity'
import { branches, roles, userBranches, userRoles, users } from '@/lib/db/schema'
import { withSystem, type Tx } from '@/lib/db/withTenant'
import { clearLimit, underLimit } from '@/lib/redis'

export type LiveUser = UserState & { mustChange: boolean; roles: string[]; perms: string[]; branchActive: boolean; branches: WorkBranch[] }
/** A branch the person may work in: their home branch first, then the active branches they are shared with. */
export type WorkBranch = { id: string; code: string; name: string }

export async function loadUserStateIn(tx: Tx, userId: string): Promise<LiveUser | undefined> {
  const [u] = await tx.select().from(users).where(eq(users.id, userId))
  if (!u) return undefined
  // Roles and permissions are read live, so a role edited by an admin applies on the very next click.
  const rs = await tx.select({ key: roles.key, kind: roles.kind, perms: roles.permissions }).from(userRoles).innerJoin(roles, eq(roles.key, userRoles.role)).where(eq(userRoles.userId, userId))
  const perms = [...new Set(rs.flatMap((r) => (r.kind === 'super' ? ALL_PERMS : r.perms)))]
  const [b] = u.branchId ? await tx.select({ id: branches.id, code: branches.code, name: branches.name, status: branches.status }).from(branches).where(eq(branches.id, u.branchId)) : []
  const shared = b ? await tx.select({ id: branches.id, code: branches.code, name: branches.name }).from(userBranches).innerJoin(branches, eq(branches.id, userBranches.branchId)).where(and(eq(userBranches.userId, userId), eq(branches.status, 'active'), eq(branches.isActive, true))) : []
  return { isActive: u.isActive, deleted: !!u.deletedAt, passwordChangedAt: u.passwordChangedAt, mustChange: u.mustChangePassword, roles: rs.map((r) => r.key), perms, branchActive: !u.branchId || b?.status === 'active', branches: b ? [{ id: b.id, code: b.code, name: b.name }, ...shared] : [] }
}

/** Current authoritative state of a user (read on every request; one indexed lookup). */
export const loadUserState = (userId: string) => withSystem((tx) => loadUserStateIn(tx, userId))

export type ChangeResult = { ok: true; pwv: number } | { ok: false; error: string }

/** The rules of a password change (no rate limit; callers add that). */
export async function changePasswordIn(tx: Tx, userId: string, current: string, next: string, ip?: string): Promise<ChangeResult> {
  const [u] = await tx.select().from(users).where(eq(users.id, userId))
  if (!u || !u.isActive || u.deletedAt) return { ok: false, error: 'Account not available' }
  if (!(await verifyPassword(u.passwordHash, current))) return { ok: false, error: 'Current password is not correct' }
  const problem = passwordProblem(next, { email: u.email, current })
  if (problem) return { ok: false, error: problem }
  const changedAt = new Date()
  await tx.update(users).set({ passwordHash: await hashPassword(next), mustChangePassword: false, passwordChangedAt: changedAt }).where(eq(users.id, userId))
  await audit(tx, { userId, role: 'system' as never, branchId: u.branchId }, { action: 'change_password', entity: 'user', entityId: userId, ip })
  return { ok: true, pwv: changedAt.getTime() }
}

export async function changeOwnPassword(userId: string, current: string, next: string, ip?: string): Promise<ChangeResult> {
  const key = `pwchange:${userId}`
  if (!(await underLimit(key, 8, 15 * 60))) return { ok: false, error: 'Too many attempts. Try again in 15 minutes.' }
  const res = await withSystem((tx) => changePasswordIn(tx, userId, current, next, ip))
  if (res.ok) await clearLimit(key)
  return res
}
