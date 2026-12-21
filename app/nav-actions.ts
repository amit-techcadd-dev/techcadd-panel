'use server'
// The person's own sidebar (lib/panel/nav-layout.ts, modules/users/nav.ts): a thin server action, as in app/actions.ts.
import { revalidatePath } from 'next/cache'
import { getActor } from '@/lib/auth/current'
import { withTenant } from '@/lib/db/withTenant'
import { userMessage } from '@/lib/errors'
import type { NavLayout } from '@/lib/panel/nav-layout'
import { getRoleNav, saveNavLayout, saveRoleNav } from '@/modules/users/nav'

/** Saves how this person arranged their menu; null = back to the standard menu. */
export async function saveNavLayoutAction(layout: NavLayout | null): Promise<{ ok: true } | { ok: false; error: string }> {
  const { actor } = await getActor()
  try {
    await withTenant(actor, (tx) => saveNavLayout(tx, actor, layout))
  } catch (e) {
    return { ok: false, error: userMessage(e, 'Could not save your menu. Please try again.', 'action.error') }
  }
  revalidatePath('/', 'layout')
  return { ok: true }
}

/** A role's menu as admin set it (Roles & Permissions -> Set menu). */
export async function getRoleNavAction(role: string) {
  const { actor } = await getActor()
  try {
    return { ok: true as const, data: await withTenant(actor, (tx) => getRoleNav(tx, actor, role)) }
  } catch (e) {
    return { ok: false as const, error: userMessage(e, 'Could not open the menu. Please try again.', 'action.error') }
  }
}

/** Sets a role's menu for everyone holding it; null = take it away. fixed: they cannot change it. */
export async function saveRoleNavAction(role: string, layout: NavLayout | null, fixed: boolean): Promise<{ ok: true } | { ok: false; error: string }> {
  const { actor } = await getActor()
  try {
    await withTenant(actor, (tx) => saveRoleNav(tx, actor, { role, layout, fixed }))
  } catch (e) {
    return { ok: false, error: userMessage(e, 'Could not save the menu. Please try again.', 'action.error') }
  }
  revalidatePath('/', 'layout')
  return { ok: true }
}
