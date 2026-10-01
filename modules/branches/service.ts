import { randomBytes } from 'crypto'
import { and, asc, eq } from 'drizzle-orm'
import { z } from 'zod'
import { audit } from '@/lib/audit'
import { hashPassword } from '@/lib/auth/password'
import { assertCan } from '@/lib/auth/permissions'
import { passwordProblem } from '@/lib/auth/validity'
import { codeForCity, nextFreeCode } from '@/lib/branch-code'
import { branches, userRoles, users } from '@/lib/db/schema'
import type { Actor, Tx } from '@/lib/db/withTenant'

// A branch is created complete: location, contact, certificate code, and its own admin login (a branch manager
// account for the branch e-mail). The branch code is generated from the city (lib/branch-code.ts). No GST.
const digits = (s: string) => s.replace(/\D/g, '')
export const createBranchInput = z.object({
  name: z.string().trim().min(3, 'Branch name is required').max(100),
  city: z.string().trim().min(2, 'City is required').max(60).regex(/[A-Za-z]{2}/, 'Enter the city name'),
  address: z.string().trim().min(5, 'Full address is required').max(300),
  state: z.string().trim().min(2, 'State is required').max(60),
  pincode: z.string().trim().transform(digits).refine((v) => /^[1-9]\d{5}$/.test(v), 'PIN code must be 6 digits'),
  phone: z.string().trim().transform((v) => digits(v).replace(/^(91|0)(?=\d{10}$)/, '')).refine((v) => /^[6-9]\d{9}$/.test(v), 'Enter a 10-digit mobile number'),
  email: z.string().trim().toLowerCase().email('Enter a valid branch e-mail'),
  certCode: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{2,10}$/, 'Certificate code: 2-10 letters/digits').optional().nullable(), // defaults to the branch code
  adminName: z.string().trim().max(100).optional().nullable(), // defaults to "<branch name> Admin"
  adminPassword: z.string().optional().nullable(), // empty = generate one
})
export type CreateBranchInput = z.input<typeof createBranchInput>

export async function listBranches(tx: Tx) {
  return tx.select().from(branches).where(eq(branches.isActive, true)).orderBy(asc(branches.name))
}

const titleCase = (s: string) => s.toLowerCase().replace(/(^|[\s-])\p{L}/gu, (m) => m.toUpperCase())
export const generatePassword = () => `Tc${randomBytes(9).toString('base64url')}7` // always has a letter and a digit

export type BranchLogin = { name: string; email: string; password: string }

export async function createBranch(tx: Tx, actor: Actor, raw: CreateBranchInput) {
  assertCan(actor.role, 'create', 'branch')
  const input = createBranchInput.parse(raw)
  const city = titleCase(input.city.replace(/\s+/g, ' '))
  const base = codeForCity(city)
  if (!base) throw new Error('Enter the city name')
  const all = await tx.select({ code: branches.code, certCode: branches.certCode }).from(branches) // inactive too: codes are never reused
  const code = nextFreeCode(base, all.map((b) => b.code))
  const certCode = input.certCode || code
  if (all.some((b) => b.certCode === certCode)) throw new Error(`Certificate code ${certCode} is already used by another branch`)

  const [taken] = await tx.select({ id: users.id }).from(users).where(eq(users.email, input.email))
  if (taken) throw new Error('This e-mail already has a login. Use the branch\'s own e-mail address')
  const password = input.adminPassword?.trim() || generatePassword()
  const problem = passwordProblem(password, { email: input.email })
  if (problem) throw new Error(`Admin password: ${problem}`)

  const values = { code, certCode, name: input.name, city, address: input.address, state: titleCase(input.state), pincode: input.pincode, phone: input.phone, email: input.email }
  const [b] = await tx.insert(branches).values(values).returning()
  const adminName = input.adminName || `${input.name} Admin`
  const [u] = await tx.insert(users).values({ name: adminName, email: input.email, branchId: b.id, passwordHash: await hashPassword(password), mustChangePassword: true }).returning()
  await tx.insert(userRoles).values({ userId: u.id, role: 'branch_manager' })
  await audit(tx, actor, { action: 'create', entity: 'branch', entityId: b.id, after: { ...values, adminUserId: u.id } })
  return { branch: b, login: { name: adminName, email: input.email, password } satisfies BranchLogin }
}

/** New one-time password for a branch's admin login (super admin only), to be mailed again. Older sessions end. */
export async function resetBranchLogin(tx: Tx, actor: Actor, branchId: string, password?: string | null) {
  assertCan(actor.role, 'create', 'branch')
  const [b] = await tx.select().from(branches).where(eq(branches.id, branchId))
  if (!b?.email) throw new Error('This branch has no e-mail address yet. Add one first.')
  const [u] = await tx.select().from(users).innerJoin(userRoles, eq(userRoles.userId, users.id))
    .where(and(eq(users.email, b.email), eq(users.branchId, b.id), eq(userRoles.role, 'branch_manager')))
  if (!u) throw new Error('No branch admin login found for this branch e-mail')
  const pw = password?.trim() || generatePassword()
  const problem = passwordProblem(pw, { email: b.email })
  if (problem) throw new Error(`Admin password: ${problem}`)
  await tx.update(users).set({ passwordHash: await hashPassword(pw), mustChangePassword: true, passwordChangedAt: new Date(), isActive: true }).where(eq(users.id, u.users.id))
  await audit(tx, actor, { action: 'reset_password', entity: 'user', entityId: u.users.id, after: { branchId: b.id, via: 'branch_login_resend' } })
  return { branch: b, login: { name: u.users.name, email: b.email, password: pw } satisfies BranchLogin }
}

