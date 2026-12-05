'use server'
// Master classes (modules/masterclasses/service.ts): thin server actions, as in app/actions.ts. Every check (ticks,
// branch, the student's own classes) is in the service.
import { revalidatePath } from 'next/cache'
import { getActor } from '@/lib/auth/current'
import { appOrigin } from '@/lib/app-url'
import { withTenant } from '@/lib/db/withTenant'
import { userMessage } from '@/lib/errors'
import {
  bookMasterClass, masterClassSeats, previewAudience, removeMasterClass, saveMasterClass, sendMasterClassWhatsApp, setMasterClassOpen,
  type McFilterInput, type McInput,
} from '@/modules/masterclasses/service'

type ActionResult<T = undefined> = { ok: true; data?: T } | { ok: false; error: string }
async function run<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() }
  } catch (e) {
    return { ok: false, error: userMessage(e, 'Something went wrong. Please try again.', 'action.error') }
  }
}

export async function saveMasterClassAction(id: string | null, input: McInput) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => saveMasterClass(tx, actor, id, input)))
  if (r.ok) revalidatePath('/master-classes')
  return r
}

export async function previewMasterClassAction(input: McFilterInput) {
  const { actor } = await getActor()
  return run(() => withTenant(actor, (tx) => previewAudience(tx, actor, input)))
}

export async function setMasterClassOpenAction(id: string, open: boolean) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => setMasterClassOpen(tx, actor, id, open)))
  if (r.ok) revalidatePath('/master-classes')
  return r
}

export async function removeMasterClassAction(id: string) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => removeMasterClass(tx, actor, id)))
  if (r.ok) revalidatePath('/master-classes')
  return r
}

export async function masterClassSeatsAction(id: string) {
  const { actor } = await getActor()
  return run(() => withTenant(actor, (tx) => masterClassSeats(tx, actor, id)))
}

export async function sendMasterClassWhatsAppAction(id: string) {
  const { actor } = await getActor()
  const origin = await appOrigin()
  const r = await run(() => withTenant(actor, (tx) => sendMasterClassWhatsApp(tx, actor, id, origin)))
  if (r.ok) revalidatePath('/master-classes')
  return r
}

/** The student: "I'm interested" (book) or "Cancel my seat". */
export async function bookMasterClassAction(id: string, book: boolean) {
  const { actor } = await getActor()
  const r = await run(() => bookMasterClass(actor, id, book))
  if (r.ok) revalidatePath('/')
  return r
}
