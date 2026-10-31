'use server'
// The person's own sidebar (lib/panel/nav-layout.ts, modules/users/nav.ts): a thin server action, as in app/actions.ts.
import { revalidatePath } from 'next/cache'
import { getActor } from '@/lib/auth/current'
import { withTenant } from '@/lib/db/withTenant'
import { userMessage } from '@/lib/errors'
import type { NavLayout } from '@/lib/panel/nav-layout'
import { saveNavLayout } from '@/modules/users/nav'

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
