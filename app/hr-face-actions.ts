'use server'
// Face attendance (modules/hr/face.ts): the branch tablet (ask from the public /tablet link or the kiosk, status,
// head office's accept / switch off / new password), face enrolment, the face check-in / check-out (check, then
// Submit), and confirming a card tap from the phone. The tablet's key lives in its httpOnly cookie (tc_tablet); a tablet
// registered before that kept it in localStorage and passes it with each call, and gets the cookie on its next check.
import { revalidatePath } from 'next/cache'
import { cookies, headers } from 'next/headers'
import { getActor } from '@/lib/auth/current'
import { httpsRequest } from '@/lib/auth/https-request'
import { pickTabletKey, TABLET_COOKIE, tabletCookieOptions } from '@/lib/auth/tablet-cookie'
import { clientIpFrom } from '@/lib/client-ip'
import { withSystem, withTenant } from '@/lib/db/withTenant'
import { userMessage } from '@/lib/errors'
import { underLimit } from '@/lib/redis'
import { confirmLocation, rekeyTablet, deviceStatus, enrolFace, faceTap, phoneShortLeave, phoneTap, publicDeviceStatus, removeFace, requestDevice, requestTabletPublic, saveBranchGeo, setDevice, type FaceTapResult, type PhoneTapResult, type ShortLeaveResult } from '@/modules/hr/face'

type ActionResult<T = undefined> = { ok: true; data?: T } | { ok: false; error: string }
async function run<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() }
  } catch (e) {
    const zod = (e as { issues?: { message: string }[] }).issues
    return { ok: false, error: zod?.[0]?.message ?? userMessage(e, 'Something went wrong. Please try again.', 'action.error') }
  }
}

/** This tablet's key: its cookie, else the one the page passed (older tablets). */
async function tabletKey(passed?: string | null) {
  return pickTabletKey((await cookies()).get(TABLET_COOKIE)?.value, passed)
}
async function keepKey(secret: string) {
  (await cookies()).set(TABLET_COOKIE, secret, { ...tabletCookieOptions, secure: await httpsRequest() })
}

/** What the tablet is: not registered, waiting, approved, switched off. */
export async function deviceStatusAction(secret: string | null) {
  const { actor } = await getActor()
  const key = await tabletKey(secret)
  let r = await run(() => withSystem((sys) => deviceStatus(sys, actor, key)))
  // the tablet's own login, signed in, but no key in this browser at all (cookies cleared): a new key, same tablet
  if (r.ok && r.data?.status === 'none' && !key) {
    const k = await withSystem((sys) => rekeyTablet(sys, actor.userId)).catch(() => null)
    if (k) { await keepKey(k.secret); r = await run(() => withSystem((sys) => deviceStatus(sys, actor, k.secret))) }
  }
  // an older tablet (key in localStorage only): give it the cookie, so its own login can sign in on it
  if (r.ok && r.data?.status !== 'none' && key && !(await cookies()).get(TABLET_COOKIE)) await keepKey(key)
  return r
}

/** This device asks to become a branch tablet (the kiosk login or HR on it). The key goes into the cookie only. */
export async function requestDeviceAction(name: string) {
  const { actor } = await getActor()
  const ua = (await headers()).get('user-agent')
  const r = await run(() => withSystem((sys) => requestDevice(sys, actor, { name, userAgent: ua })))
  if (!r.ok) return r
  await keepKey(r.data!.secret)
  revalidatePath('/hr/employees')
  return { ok: true as const, data: { code: r.data!.code } }
}

/** The public /tablet link (signed out): the branches to pick from are on the page; this sends the request. */
export async function requestTabletPublicAction(input: { name: string; branchId: string }): Promise<ActionResult<{ code: string }>> {
  const h = await headers()
  const ip = clientIpFrom(h)
  // a public form: a few requests an hour from one address, and a cap for everyone together
  if (!(await underLimit(`tablet:ask:${ip ?? 'unknown'}`, 5, 3600)) || !(await underLimit('tablet:ask:all', 60, 3600))) return { ok: false, error: 'Too many requests. Try again in an hour.' }
  // this browser has asked already (waiting or accepted): no second tablet for it
  const key = await tabletKey()
  const now = key ? await withSystem((sys) => publicDeviceStatus(sys, key)) : null
  if (now && (now.status === 'pending' || now.status === 'approved')) return { ok: false, error: `This tablet has already asked (${now.code}). Ask head office to accept it.` }
  const r = await run(() => withSystem((sys) => requestTabletPublic(sys, { name: input.name, branchId: input.branchId, userAgent: h.get('user-agent'), ip })))
  if (!r.ok) return r
  await keepKey(r.data!.secret)
  return { ok: true, data: { code: r.data!.code } }
}

/** The public /tablet page asks how this tablet stands (by its cookie). */
export async function tabletStatusPublicAction() {
  const key = await tabletKey()
  return run(() => withSystem((sys) => publicDeviceStatus(sys, key)))
}

/** Head office: accept, switch off, remove a tablet, or give its login a new password (login ID and password shown once). */
export async function setDeviceAction(id: string, action: 'approve' | 'revoke' | 'remove' | 'password') {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => setDevice(tx, actor, id, action)))
  if (r.ok) revalidatePath('/hr/employees')
  return r
}

/** Enrols a face on the tablet: the face numbers of 3 looks and the employee's consent (on the tablet's own login, the employee's own ID too). */
export async function enrolFaceAction(secret: string | null, input: { userId: string; descriptors: number[][]; consent: boolean; confirmCode?: string | null }) {
  const { actor } = await getActor()
  const key = await tabletKey(secret)
  const r = await run(() => withTenant(actor, (tx) => withSystem((sys) => enrolFace(tx, sys, actor, key, input as { userId: string; descriptors: number[][]; consent: true; confirmCode?: string | null }))))
  if (r.ok) revalidatePath('/hr/faces')
  return r
}

export async function removeFaceAction(userId: string) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => withSystem((sys) => removeFace(tx, sys, actor, userId))))
  if (r.ok) revalidatePath('/hr/faces')
  return r
}

/**
 * The tablet's face check-in / check-out: FormData with who, action, numbers (JSON), blink, turn, photo, and the step:
 * step=check matches the face and sends back the name, time and a ticket (nothing saved); step=submit with that ticket
 * (and lat, lng) saves it at the scanned time. Without a step it saves at once (older tablet pages).
 */
export async function faceTapAction(form: FormData): Promise<FaceTapResult> {
  const { actor } = await getActor()
  try {
    const file = form.get('photo')
    const blob = file instanceof Blob && file.size > 0 ? file : null
    if (blob && blob.size > 1024 * 1024) return { ok: false, message: 'The picture is too large. Please try again.' }
    const photo = blob ? { data: Buffer.from(await blob.arrayBuffer()), mime: blob.type } : null
    let numbers: unknown = null
    try { numbers = JSON.parse(String(form.get('numbers') ?? 'null')) } catch { numbers = null }
    const num = (k: string) => { const v = form.get(k); const n = v === null || v === '' ? NaN : Number(v); return Number.isFinite(n) ? n : null }
    const stepName = form.get('step')
    const step = stepName === 'check' ? { preview: true } : stepName === 'submit' ? { token: String(form.get('token') ?? ''), lat: num('lat'), lng: num('lng') } : { lat: num('lat'), lng: num('lng') }
    const key = await tabletKey(String(form.get('device') ?? ''))
    const r = await withTenant(actor, (tx) => withSystem((sys) => faceTap(tx, sys, actor, key, {
      who: String(form.get('who') ?? ''), action: form.get('action') === 'out' ? 'out' : form.get('action') === 'in' ? 'in' : form.get('action') === 'short' ? 'short' : 'auto', hours: num('hours'), descriptor: numbers as number[],
      liveness: { blink: form.get('blink') === '1', turn: form.get('turn') === '1' } as { blink: true; turn: true },
    }, stepName === 'check' ? null : photo, step)))
    if (r.ok && !r.preview) revalidatePath('/hr/attendance')
    // the tablet shows how well the face matched, in words (the exact distance stays on the server)
    const match: FaceTapResult['match'] = r.ok && r.distance !== undefined ? (r.distance < 0.35 ? 'strong' : r.distance < 0.43 ? 'good' : 'fair') : undefined
    return { ...r, distance: undefined, match }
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

/**
 * My HR → Mark attendance from the employee's own phone: FormData with action (in / out), numbers (the face, JSON),
 * blink, photo (JPEG, at most 1 MB), lat, lng, accuracy. Only themselves; the picture and the location are kept.
 */
export async function phoneTapAction(form: FormData): Promise<PhoneTapResult> {
  const { actor } = await getActor()
  try {
    if (!(await underLimit(`phone-tap:${actor.userId}`, 20, 3600))) return { ok: false, message: 'Too many tries. Try again later or ask HR.' }
    const file = form.get('photo')
    const blob = file instanceof Blob && file.size > 0 ? file : null
    if (blob && blob.size > 1024 * 1024) return { ok: false, message: 'The picture is too large. Please try again.' }
    const photo = blob ? { data: Buffer.from(await blob.arrayBuffer()), mime: blob.type } : null
    let numbers: unknown = null
    try { numbers = JSON.parse(String(form.get('numbers') ?? 'null')) } catch { numbers = null }
    const num = (k: string) => { const v = form.get(k); const n = v === null || v === '' ? NaN : Number(v); return Number.isFinite(n) ? n : null }
    const r = await withSystem((sys) => phoneTap(sys, actor, {
      action: form.get('action') === 'out' ? 'out' : 'in', descriptor: Array.isArray(numbers) ? numbers as number[] : null,
      liveness: { blink: form.get('blink') === '1' },
      lat: num('lat') as number, lng: num('lng') as number, accuracy: num('accuracy'),
      wfh: form.get('wfh') === '1', remark: String(form.get('remark') ?? '').slice(0, 400) || null,
    }, photo))
    if (r.ok) { revalidatePath('/my-hr'); revalidatePath('/hr/attendance') }
    return r
  } catch (e) {
    const zod = (e as { issues?: { message: string }[] }).issues
    return { ok: false, message: zod?.[0]?.message ?? userMessage(e, 'Something went wrong. Please try again.', 'action.error') }
  }
}

/** HR rules: the branch's location and radius for the phone check. */
export async function saveBranchGeoAction(p: { branchId: string; lat: number | null; lng: number | null; radiusM: number }) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => saveBranchGeo(tx, actor, p)))
  if (r.ok) revalidatePath('/hr/attendance')
  return r
}

/** Short leave from the employee's own login: going out ("out") and back ("back"), with the location. */
/** FormData: action (out / back), lat, lng, accuracy, and photo (JPEG, at most 1 MB) for "back". */
export async function phoneShortLeaveAction(form: FormData): Promise<ShortLeaveResult> {
  const { actor } = await getActor()
  try {
    if (!(await underLimit(`short-leave:${actor.userId}`, 20, 3600))) return { ok: false, message: 'Too many tries. Try again later or ask HR.' }
    const file = form.get('photo')
    const blob = file instanceof Blob && file.size > 0 ? file : null
    if (blob && blob.size > 1024 * 1024) return { ok: false, message: 'The picture is too large. Please try again.' }
    const photo = blob ? { data: Buffer.from(await blob.arrayBuffer()), mime: blob.type } : null
    const num = (k: string) => { const v = form.get(k); const n = v === null || v === '' ? NaN : Number(v); return Number.isFinite(n) ? n : null }
    const r = await withSystem((sys) => phoneShortLeave(sys, actor, { action: form.get('action') === 'back' ? 'back' : 'out', lat: num('lat') as number, lng: num('lng') as number, accuracy: num('accuracy') }, photo))
    if (r.ok) { revalidatePath('/my-hr'); revalidatePath('/dashboard'); revalidatePath('/hr/attendance') }
    return r
  } catch (e) {
    const zod = (e as { issues?: { message: string }[] }).issues
    return { ok: false, message: zod?.[0]?.message ?? userMessage(e, 'Something went wrong. Please try again.', 'action.error') }
  }
}
