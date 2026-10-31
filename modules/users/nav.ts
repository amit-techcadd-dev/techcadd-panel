// Each person's own sidebar (user_nav_layouts, migration 0111): read and saved by that person only (RLS).
import { eq } from 'drizzle-orm'
import { audit } from '@/lib/audit'
import { userNavLayouts } from '@/lib/db/schema'
import type { Actor, Tx } from '@/lib/db/withTenant'
import { cleanLayout, type NavLayout } from '@/lib/panel/nav-layout'

export async function getNavLayout(tx: Tx, actor: Actor): Promise<NavLayout | null> {
  const [r] = await tx.select({ layout: userNavLayouts.layout }).from(userNavLayouts).where(eq(userNavLayouts.userId, actor.userId))
  if (!r) return null
  try { return cleanLayout(r.layout) } catch { return null } // an old or broken copy: the standard menu
}

/** Saves the person's menu; null puts back the standard one. */
export async function saveNavLayout(tx: Tx, actor: Actor, raw: unknown) {
  if (actor.role === 'student') throw new Error('Forbidden')
  if (raw === null) {
    await tx.delete(userNavLayouts).where(eq(userNavLayouts.userId, actor.userId))
    await audit(tx, actor, { action: 'reset', entity: 'nav_layout', entityId: actor.userId })
    return
  }
  const layout = cleanLayout(raw)
  await tx.insert(userNavLayouts).values({ userId: actor.userId, layout }).onConflictDoUpdate({ target: userNavLayouts.userId, set: { layout, updatedAt: new Date() } })
  await audit(tx, actor, { action: 'update', entity: 'nav_layout', entityId: actor.userId })
}
