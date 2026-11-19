// Roles & permissions administration. Only a super admin (role:update) changes roles; RLS on `roles` enforces it too.
import { and, eq, inArray, sql } from 'drizzle-orm'
import { z } from 'zod'
import { audit } from '@/lib/audit'
import { ALL_PERMS, assertCan, withRequired } from '@/lib/auth/permissions'
import { lookups, roles, userRoles } from '@/lib/db/schema'
import type { Actor, Tx } from '@/lib/db/withTenant'

export type RoleRow = { key: string; name: string; description: string | null; kind: string; locked: boolean; isSystem: boolean; noBranch: boolean; permissions: string[]; users: number
  /** which leads it sees, by source id (null = every source) */
  leadSources: string[] | null }

export async function listRoles(tx: Tx): Promise<RoleRow[]> {
  const res = await tx.execute<{ key: string; name: string; description: string | null; kind: string; locked: boolean; is_system: boolean; no_branch: boolean; permissions: string[]; users: number; lead_sources: string[] | null }>(sql`
    select r.key, r.name, r.description, r.kind, r.locked, r.is_system, r.no_branch, r.permissions, r.lead_sources::text[] as lead_sources,
      (select count(*)::int from user_roles ur join users u on u.id = ur.user_id where ur.role = r.key and u.deleted_at is null and u.is_active) as users
    from roles r order by r.is_system desc, r.name`)
  return res.rows.map((r) => ({ key: r.key, name: r.name, description: r.description, kind: r.kind, locked: r.locked, isSystem: r.is_system, noBranch: r.no_branch, permissions: r.permissions, users: Number(r.users), leadSources: r.lead_sources ?? null }))
}

const VALID = new Set<string>(ALL_PERMS)
export const saveRoleInput = z.object({
  key: z.string().optional().nullable(), // absent = create a new role
  name: z.string().trim().min(2, 'Role name is required').max(60),
  description: z.string().trim().max(300).optional().nullable(),
  permissions: z.array(z.string()).refine((ps) => ps.every((p) => VALID.has(p)), 'Unknown permission'),
  /** works for the whole institute: a login with only such roles needs no branch (left as it is when absent) */
  noBranch: z.boolean().optional(),
})
export type SaveRoleInput = z.input<typeof saveRoleInput>

const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^(\d)/, 'r_$1').slice(0, 40)

export async function saveRole(tx: Tx, actor: Actor, raw: SaveRoleInput) {
  assertCan(actor, 'update', 'role')
  const input = saveRoleInput.parse(raw)
  const perms = withRequired(input.permissions).sort()
  if (input.key) {
    const [r] = await tx.select().from(roles).where(eq(roles.key, input.key))
    if (!r) throw new Error('Role not found')
    if (r.locked) throw new Error(`${r.name} cannot be changed`)
    if (r.noBranch && input.noBranch === false) {
      const [{ n }] = (await tx.execute<{ n: number }>(sql`select count(*)::int as n from user_roles ur join users u on u.id = ur.user_id
        where ur.role = ${r.key} and u.branch_id is null and u.deleted_at is null and not exists (select 1 from user_roles s join roles x on x.key = s.role where s.user_id = u.id and x.kind = 'super')`)).rows
      if (n) throw new Error(`${n} login(s) with no branch hold ${r.name}: give them a branch or another role first`)
    }
    await tx.update(roles).set({ name: input.name, description: input.description ?? null, permissions: perms, ...(input.noBranch !== undefined && { noBranch: input.noBranch }), updatedAt: new Date() }).where(eq(roles.key, r.key))
    await audit(tx, actor, { action: 'update', entity: 'role', entityId: r.key, before: { name: r.name, permissions: r.permissions }, after: { name: input.name, permissions: perms } })
    return r.key
  }
  let key = slug(input.name)
  if (key.length < 2) throw new Error('Use letters in the role name')
  const taken = new Set((await tx.select({ key: roles.key }).from(roles)).map((r) => r.key))
  for (let n = 2; taken.has(key); n++) key = `${slug(input.name).slice(0, 36)}_${n}`
  const [byName] = await tx.select().from(roles).where(sql`lower(${roles.name}) = lower(${input.name})`)
  if (byName) throw new Error(`A role called "${byName.name}" already exists`)
  await tx.insert(roles).values({ key, name: input.name, description: input.description ?? null, kind: 'staff', permissions: perms, noBranch: input.noBranch ?? false })
  await audit(tx, actor, { action: 'create', entity: 'role', entityId: key, after: { name: input.name, permissions: perms } })
  return key
}

/**
 * Which leads a role sees, by source: null = every source; a list = only leads from those sources (a lead given to the
 * person or added by them is always theirs). The database enforces it (policy lead_sources, migration 0130l).
 */
export async function setRoleLeadSources(tx: Tx, actor: Actor, key: string, sources: string[] | null) {
  assertCan(actor, 'update', 'role')
  const list = sources === null ? null : z.array(z.string().uuid()).min(1, 'Pick at least one source, or choose All leads').parse([...new Set(sources)])
  const [r] = await tx.select().from(roles).where(eq(roles.key, key))
  if (!r) throw new Error('Role not found')
  if (r.locked || r.kind !== 'staff') throw new Error(`${r.name} cannot be changed`)
  if (list) {
    const known = await tx.select({ id: lookups.id }).from(lookups).where(and(eq(lookups.kind, 'enquiry_source'), inArray(lookups.id, list)))
    if (known.length !== list.length) throw new Error('Unknown lead source')
  }
  await tx.update(roles).set({ leadSources: list, updatedAt: new Date() }).where(eq(roles.key, key))
  await audit(tx, actor, { action: 'update', entity: 'role', entityId: key, before: { leadSources: r.leadSources }, after: { leadSources: list } })
}

/** Custom roles only, and only when nobody holds them. */
export async function deleteRole(tx: Tx, actor: Actor, key: string) {
  assertCan(actor, 'update', 'role')
  const [r] = await tx.select().from(roles).where(eq(roles.key, key))
  if (!r) throw new Error('Role not found')
  if (r.isSystem || r.locked) throw new Error('Built-in roles cannot be deleted (you can change their permissions)')
  const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(userRoles).where(eq(userRoles.role, key))
  if (n) throw new Error(`${n} user(s) still have this role. Remove it from them first`)
  await tx.delete(roles).where(eq(roles.key, key))
  await audit(tx, actor, { action: 'delete', entity: 'role', entityId: key, before: { name: r.name, permissions: r.permissions } })
}
