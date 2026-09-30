import { randomBytes } from 'crypto'
import { eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import { audit } from '@/lib/audit'
import { assertCan } from '@/lib/auth/permissions'
import { hashPassword } from '@/lib/auth/password'
import { persons, registrations, userRoles, users } from '@/lib/db/schema'
import type { Role } from '@/lib/db/schema'
import type { Actor, Tx } from '@/lib/db/withTenant'

const STAFF_ROLES = ['branch_manager', 'counselor', 'front_desk', 'accountant', 'trainer'] as const
// A branch manager may add day-to-day staff to their own branch, but not other managers or admins.
const MANAGER_MAY_CREATE: Role[] = ['counselor', 'front_desk', 'accountant', 'trainer']

export const createUserInput = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().toLowerCase().email(),
  role: z.enum(['super_admin', ...STAFF_ROLES]),
  branchId: z.string().uuid().optional().nullable(),
})
export type CreateUserInput = z.infer<typeof createUserInput>

export type StaffRow = { id: string; name: string; email: string; roles: Role[]; branchCode: string | null; branchName: string | null; isActive: boolean }

export async function listUsers(tx: Tx, actor: Actor): Promise<StaffRow[]> {
  assertCan(actor.role, 'read', 'user')
  const res = await tx.execute<{ id: string; name: string; email: string; roles: Role[]; code: string | null; bname: string | null; is_active: boolean }>(sql`
    select u.id, u.name, u.email, u.is_active, b.code, b.name as bname,
      coalesce((select array_agg(ur.role::text order by ur.role) from user_roles ur where ur.user_id = u.id), '{}') as roles
    from users u left join branches b on b.id = u.branch_id where u.deleted_at is null order by u.is_active desc, u.name`)
  return res.rows.map((r) => ({ id: r.id, name: r.name, email: r.email, roles: r.roles, branchCode: r.code, branchName: r.bname, isActive: r.is_active }))
}

/** Creates a staff login with a one-time temporary password (returned once, never stored in plain text). */
export async function createUser(tx: Tx, actor: Actor, raw: CreateUserInput) {
  assertCan(actor.role, 'create', 'user')
  const input = createUserInput.parse(raw)
  let branchId = input.branchId ?? null

  if (actor.role !== 'super_admin') {
    if (!MANAGER_MAY_CREATE.includes(input.role)) throw new Error('Forbidden: you cannot create this role')
    branchId = actor.branchId // managers only ever add to their own branch
  } else if (input.role === 'super_admin') {
    branchId = null
  } else if (!branchId) {
    throw new Error('Choose a branch for this staff member')
  }

  const [dup] = await tx.select({ id: users.id }).from(users).where(eq(users.email, input.email))
  if (dup) throw new Error('A user with this email already exists')

  const tempPassword = randomBytes(9).toString('base64url')
  const [u] = await tx.insert(users).values({ name: input.name, email: input.email, branchId, passwordHash: await hashPassword(tempPassword), mustChangePassword: true }).returning()
  await tx.insert(userRoles).values({ userId: u.id, role: input.role })
  await audit(tx, actor, { action: 'create', entity: 'user', entityId: u.id, after: { email: input.email, role: input.role, branchId } })
  return { user: u, tempPassword }
}

export async function setUserActive(tx: Tx, actor: Actor, userId: string, active: boolean) {
  assertCan(actor.role, 'update', 'user')
  if (userId === actor.userId) throw new Error('You cannot deactivate your own account')
  const [u] = await tx.update(users).set({ isActive: active }).where(eq(users.id, userId)).returning()
  if (!u) throw new Error('User not found')
  await audit(tx, actor, { action: active ? 'activate' : 'deactivate', entity: 'user', entityId: userId })
  return u
}

/** Gives an enrolled student a portal login (their own fees, receipts, attendance and certificate - nothing else). */
export async function createStudentLogin(tx: Tx, actor: Actor, input: { registrationId: string; email?: string | null }) {
  assertCan(actor.role, 'create', 'user')
  const [reg] = await tx.select().from(registrations).where(eq(registrations.id, input.registrationId))
  if (!reg) throw new Error('Registration not found')
  const [person] = await tx.select().from(persons).where(eq(persons.id, reg.personId))
  if (!person) throw new Error('Student not found')
  if (person.userId) throw new Error('This student already has a login')
  const email = z.string().trim().toLowerCase().email('Enter a valid email').parse(input.email ?? person.email ?? '')
  const [dup] = await tx.select({ id: users.id }).from(users).where(eq(users.email, email))
  if (dup) throw new Error('A user with this email already exists')

  const tempPassword = randomBytes(9).toString('base64url')
  const name = `${person.firstName} ${person.lastName ?? ''}`.trim()
  const [u] = await tx.insert(users).values({ name, email, branchId: person.branchId, passwordHash: await hashPassword(tempPassword), mustChangePassword: true }).returning()
  await tx.insert(userRoles).values({ userId: u.id, role: 'student' })
  await tx.update(persons).set({ userId: u.id, email: person.email ?? email }).where(eq(persons.id, person.id))
  await audit(tx, actor, { action: 'create_student_login', entity: 'user', entityId: u.id, after: { personId: person.id, email } })
  return { user: u, tempPassword }
}

/**
 * Admin password reset: issues a new one-time password, forces a change at next sign-in and voids the user's
 * existing sessions. A manager may reset staff and students of their own branch; only a super admin may reset
 * managers or other admins. Nobody resets their own password this way (use "change password").
 */
export async function resetUserPassword(tx: Tx, actor: Actor, userId: string) {
  assertCan(actor.role, 'update', 'user')
  if (userId === actor.userId) throw new Error('Use "change password" for your own account')
  const [u] = await tx.select().from(users).where(eq(users.id, userId)) // RLS: only this branch (or all, for super admin)
  if (!u) throw new Error('User not found')
  const roles = (await tx.select().from(userRoles).where(eq(userRoles.userId, userId))).map((r) => r.role)
  if (actor.role !== 'super_admin' && roles.some((r) => r === 'super_admin' || r === 'branch_manager')) throw new Error('Forbidden: only a super admin can reset a manager or admin')
  const tempPassword = randomBytes(9).toString('base64url')
  await tx.update(users).set({ passwordHash: await hashPassword(tempPassword), mustChangePassword: true, passwordChangedAt: new Date() }).where(eq(users.id, userId))
  await audit(tx, actor, { action: 'reset_password', entity: 'user', entityId: userId })
  return { email: u.email, tempPassword }
}
