'use server'
// Team groups (modules/hr/groups.ts): thin server actions.
import { revalidatePath } from 'next/cache'
import { getActor } from '@/lib/auth/current'
import { withTenant } from '@/lib/db/withTenant'
import { userMessage } from '@/lib/errors'
import { deleteGroup, saveGroup, type GroupInput } from '@/modules/hr/groups'

type ActionResult<T = undefined> = { ok: true; data?: T } | { ok: false; error: string }
async function run<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() }
  } catch (e) {
    const zod = (e as { issues?: { message: string }[] }).issues
    return { ok: false, error: zod?.[0]?.message ?? userMessage(e, 'Something went wrong. Please try again.', 'action.error') }
  }
}
const fresh = () => { revalidatePath('/hr/teams'); revalidatePath('/my-hr'); revalidatePath('/weekly-reports'); revalidatePath('/hr/leaves') }

export async function saveGroupAction(input: GroupInput) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => saveGroup(tx, actor, input)))
  if (r.ok) fresh()
  return r
}

export async function deleteGroupAction(id: string) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => deleteGroup(tx, actor, id)))
  if (r.ok) fresh()
  return r
}
