'use server'
// Face attendance (modules/hr/face.ts): the branch tablet (ask, status, approve), face enrolment, the face check-in /
// check-out, and confirming a card tap from the phone. The tablet's secret travels with each call from the tablet.
import { revalidatePath } from 'next/cache'
import { headers } from 'next/headers'
import { getActor } from '@/lib/auth/current'
import { withSystem, withTenant } from '@/lib/db/withTenant'
import { userMessage } from '@/lib/errors'
import { confirmLocation, deviceStatus, enrolFace, faceTap, removeFace, requestDevice, saveBranchGeo, setDevice, type FaceTapResult } from '@/modules/hr/face'

type ActionResult<T = undefined> = { ok: true; data?: T } | { ok: false; error: string }
async function run<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() }
  } catch (e) {
    const zod = (e as { issues?: { message: string }[] }).issues
    return { ok: false, error: zod?.[0]?.message ?? userMessage(e, 'Something went wrong. Please try again.', 'action.error') }
  }
}

/** What the tablet is: not registered, waiting, approved, switched off. */
export async function deviceStatusAction(secret: string | null) {
  const { actor } = await getActor()
  return run(() => withSystem((sys) => deviceStatus(sys, actor, secret)))
}

/** This device asks to become a branch tablet (the kiosk login or HR on it). */
export async function requestDeviceAction(name: string) {
  const { actor } = await getActor()
  const ua = (await headers()).get('user-agent')
  const r = await run(() => withSystem((sys) => requestDevice(sys, actor, { name, userAgent: ua })))
  if (r.ok) revalidatePath('/hr/employees')
  return r
}

/** Head office: approve, switch off or remove a tablet. */
export async function setDeviceAction(id: string, action: 'approve' | 'revoke' | 'remove') {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => setDevice(tx, actor, id, action)))
  if (r.ok) revalidatePath('/hr/employees')
  return r
}

/** HR enrols a face on the tablet: the face numbers of 3 looks and the employee's consent. */
export async function enrolFaceAction(secret: string | null, input: { userId: string; descriptors: number[][]; consent: boolean }) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => withSystem((sys) => enrolFace(tx, sys, actor, secret, input as { userId: string; descriptors: number[][]; consent: true }))))
  if (r.ok) revalidatePath('/hr/faces')
  return r
}

export async function removeFaceAction(userId: string) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => withSystem((sys) => removeFace(tx, sys, actor, userId))))
  if (r.ok) revalidatePath('/hr/faces')
  return r
}

/** The tablet's face check-in / check-out: FormData with device, who, action, numbers (JSON), blink, turn, photo. */
export async function faceTapAction(form: FormData): Promise<FaceTapResult> {
  const { actor } = await getActor()
  try {
    const file = form.get('photo')
    const blob = file instanceof Blob && file.size > 0 ? file : null
    if (blob && blob.size > 1024 * 1024) return { ok: false, message: 'The picture is too large. Please try again.' }
    const photo = blob ? { data: Buffer.from(await blob.arrayBuffer()), mime: blob.type } : null
    let numbers: unknown = null
    try { numbers = JSON.parse(String(form.get('numbers') ?? 'null')) } catch { numbers = null }
    const r = await withTenant(actor, (tx) => withSystem((sys) => faceTap(tx, sys, actor, String(form.get('device') ?? ''), {
      who: String(form.get('who') ?? ''), action: form.get('action') === 'out' ? 'out' : 'in', descriptor: numbers as number[],
      liveness: { blink: form.get('blink') === '1', turn: form.get('turn') === '1' } as { blink: true; turn: true },
    }, photo)))
    if (r.ok) revalidatePath('/hr/attendance')
    return { ...r, distance: undefined }
  } catch (e) {
    const zod = (e as { issues?: { message: string }[] }).issues
    return { ok: false, message: zod?.[0]?.message ?? userMessage(e, 'Something went wrong. Please try again.', 'action.error') }
  }
}

/** My HR → Today: "I am at the branch" for today's card tap. */
export async function confirmLocationAction(p: { lat: number; lng: number; accuracy?: number | null }) {
  const { actor } = await getActor()
  const r = await run(() => withSystem((sys) => confirmLocation(sys, actor, p)))
  if (r.ok) { revalidatePath('/my-hr'); revalidatePath('/hr/attendance') }
  return r
}

/** HR rules: the branch's location and radius for the phone check. */
export async function saveBranchGeoAction(p: { branchId: string; lat: number | null; lng: number | null; radiusM: number }) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => saveBranchGeo(tx, actor, p)))
  if (r.ok) revalidatePath('/hr/attendance')
  return r
}
