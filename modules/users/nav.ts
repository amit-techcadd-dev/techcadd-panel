// The sidebar: each person's own (user_nav_layouts, 0111), read and saved by that person only (RLS), and a menu per
// role (role_nav_layouts, 0192) that admin sets for everyone holding the role. A fixed role menu is what they get, and
// they cannot change it; a role menu that is not fixed is only where they start, until they arrange their own.
import { eq, inArray } from 'drizzle-orm'
import { assertCan } from '@/lib/auth/permissions'
import { audit } from '@/lib/audit'
import { roleNavLayouts, roles, userNavLayouts } from '@/lib/db/schema'
import type { Actor, Tx } from '@/lib/db/withTenant'
import { cleanLayout, type NavLayout } from '@/lib/panel/nav-layout'

const safe = (raw: unknown): NavLayout | null => { try { return cleanLayout(raw) } catch { return null } } // an old or broken copy: the standard menu

/** fixed: set by admin for their role (Customise menu is closed); role: the role whose menu it is (null = their own / standard) */
export type MyNav = { layout: NavLayout | null; fixed: boolean; role: string | null }

/** The role menu that applies to this person: their working role's first, then any other role they hold. */
async function roleNavFor(tx: Tx, actor: Actor) {
  const keys = [...new Set([actor.role, ...(actor.roles ?? [])])]
  const rows = await tx.select().from(roleNavLayouts).where(inArray(roleNavLayouts.role, keys))
  // a fixed one wins over one that is only a starting menu
  const ordered = keys.map((k) => rows.find((r) => r.role === k)).filter((r): r is NonNullable<typeof r> => !!r)
  return ordered.find((r) => r.fixed) ?? ordered[0] ?? null
}

export async function getNavLayout(tx: Tx, actor: Actor): Promise<MyNav> {
  const role = await roleNavFor(tx, actor)
  if (role?.fixed) return { layout: safe(role.layout), fixed: true, role: role.role }
  const [own] = await tx.select({ layout: userNavLayouts.layout }).from(userNavLayouts).where(eq(userNavLayouts.userId, actor.userId))
  if (own) return { layout: safe(own.layout), fixed: false, role: null }
  return { layout: role ? safe(role.layout) : null, fixed: false, role: role?.role ?? null }
}

/** Saves the person's menu; null puts back the standard one (or their role's). Refused when admin fixed their role's menu. */
export async function saveNavLayout(tx: Tx, actor: Actor, raw: unknown) {
  if (actor.role === 'student') throw new Error('Forbidden')
  if ((await roleNavFor(tx, actor))?.fixed) throw new Error('Your menu is set by admin for your role, so it cannot be changed here')
  if (raw === null) {
    await tx.delete(userNavLayouts).where(eq(userNavLayouts.userId, actor.userId))
    await audit(tx, actor, { action: 'reset', entity: 'nav_layout', entityId: actor.userId })
    return
  }
  const layout = cleanLayout(raw)
  await tx.insert(userNavLayouts).values({ userId: actor.userId, layout }).onConflictDoUpdate({ target: userNavLayouts.userId, set: { layout, updatedAt: new Date() } })
  await audit(tx, actor, { action: 'update', entity: 'nav_layout', entityId: actor.userId })
}

/** A role's menu as admin set it (null = none: the standard menu). */
export async function getRoleNav(tx: Tx, actor: Actor, role: string): Promise<{ layout: NavLayout | null; fixed: boolean }> {
  assertCan(actor, 'read', 'role')
  const [r] = await tx.select().from(roleNavLayouts).where(eq(roleNavLayouts.role, String(role)))
  return r ? { layout: safe(r.layout), fixed: r.fixed } : { layout: null, fixed: true }
}

/**
 * Sets the menu of a role for everyone holding it (Roles & Permissions, "Edit roles"); null takes it away (back to the
 * standard menu, or each person's own). fixed: they cannot change it.
 */
export async function saveRoleNav(tx: Tx, actor: Actor, p: { role: string; layout: unknown; fixed: boolean }) {
  assertCan(actor, 'update', 'role')
  const [r] = await tx.select({ key: roles.key, kind: roles.kind }).from(roles).where(eq(roles.key, String(p.role)))
  if (!r) throw new Error('Role not found')
  if (r.kind === 'student' || ['b2b_partner', 'campus_contact'].includes(r.key)) throw new Error('This login does not use the staff menu')
  if (p.layout === null) {
    await tx.delete(roleNavLayouts).where(eq(roleNavLayouts.role, r.key))
    await audit(tx, actor, { action: 'reset', entity: 'role_nav_layout', entityId: r.key })
    return
  }
  const layout = cleanLayout(p.layout), fixed = !!p.fixed
  await tx.insert(roleNavLayouts).values({ role: r.key, layout, fixed, updatedBy: actor.userId })
    .onConflictDoUpdate({ target: roleNavLayouts.role, set: { layout, fixed, updatedBy: actor.userId, updatedAt: new Date() } })
  await audit(tx, actor, { action: 'update', entity: 'role_nav_layout', entityId: r.key, after: { fixed, groups: layout.groups.length, hidden: layout.hidden.length } })
}
