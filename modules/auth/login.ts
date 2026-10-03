import { eq } from 'drizzle-orm'
import { audit } from '@/lib/audit'
import { verifyPassword } from '@/lib/auth/password'
import { primaryRole, type Session } from '@/lib/auth/session'
import { branches, persons, userRoles, users } from '@/lib/db/schema'
import { withSystem } from '@/lib/db/withTenant'
import { clearLimit, underLimit } from '@/lib/redis'

/** twoFactor: the password was right, but the person also asked for a code by e-mail before the session starts. */
export type LoginResult = { ok: true; session: Session; twoFactor: boolean } | { ok: false; error: string }

export const BRANCH_NOT_READY = 'Your branch is still being set up. You can sign in once head office activates it.'

const GENERIC = 'Invalid email or password'

export async function login(emailRaw: string, password: string, ip?: string): Promise<LoginResult> {
  const email = emailRaw.trim().toLowerCase()
  const rlKey = `login:${email}:${ip ?? 'na'}`
  // TODO: re-enable the sign-in attempt limit (switched off for now).
  // if (!(await underLimit(rlKey, 5, 15 * 60))) return { ok: false, error: 'Too many attempts. Try again in 15 minutes.' }

  const result = await withSystem(async (tx) => {
    const [u] = await tx.select().from(users).where(eq(users.email, email))
    if (!u || !u.isActive || u.deletedAt) return null
    if (!(await verifyPassword(u.passwordHash, password))) return null
    const roles = (await tx.select().from(userRoles).where(eq(userRoles.userId, u.id))).map((r) => r.role)
    if (!roles.length) return null
    let branchName: string | null = null
    if (u.branchId) {
      const [b] = await tx.select().from(branches).where(eq(branches.id, u.branchId))
      branchName = b?.name ?? null
      // Said only AFTER the password is verified, so it reveals nothing to someone guessing.
      if (b && b.status !== 'active') return 'not_ready' as const
    }
    const role = primaryRole(roles)
    let personId: string | null = null
    if (role === 'student') {
      const [p] = await tx.select({ id: persons.id }).from(persons).where(eq(persons.userId, u.id))
      if (!p) return null // a student login without a linked student record is unusable
      personId = p.id
    }
    const session: Session = { userId: u.id, name: u.name, email: u.email, roles, role, branchId: u.branchId, branchName, personId, pwv: u.passwordChangedAt.getTime() }
    await tx.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, u.id))
    await audit(tx, { userId: u.id, role: session.role, branchId: u.branchId }, { action: u.twoFactorEmail ? 'login_password_ok' : 'login', entity: 'user', entityId: u.id, ip })
    return { session, twoFactor: u.twoFactorEmail }
  })

  if (result === 'not_ready') return { ok: false, error: BRANCH_NOT_READY }
  if (!result) return { ok: false, error: GENERIC }
  await clearLimit(rlKey)
  return { ok: true, ...result }
}
