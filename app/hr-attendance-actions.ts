'use server'
// Staff attendance and the kiosk (modules/hr/attendance.ts): thin server actions, as in app/expense-actions.ts.
import { revalidatePath } from 'next/cache'
import { cookies } from 'next/headers'
import { pickTabletKey, TABLET_COOKIE } from '@/lib/auth/tablet-cookie'
import { getActor } from '@/lib/auth/current'
import { withSystem, withTenant } from '@/lib/db/withTenant'
import { approvedDevice } from '@/modules/hr/face'
import { resetHrData, type ResetParts } from '@/modules/hr/reset'
import { userMessage } from '@/lib/errors'
import {
  addHoliday, attendanceSheet, bulkSetTimes, deleteHoliday, editTimes, employeeMonth, employeeMonthSheet, kioskTap, manualTap, markPresent, saveRules, type KioskResult, deleteDay, resetAttendance } from '@/modules/hr/attendance'
import { deleteSeason, saveSeason, setFollowSeason, type SeasonInput } from '@/modules/hr/seasons'

type ActionResult<T = undefined> = { ok: true; data?: T } | { ok: false; error: string }
async function run<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() }
  } catch (e) {
    const zod = (e as { issues?: { message: string }[] }).issues
    return { ok: false, error: zod?.[0]?.message ?? userMessage(e, 'Something went wrong. Please try again.', 'action.error') }
  }
}
const fresh = () => { revalidatePath('/hr/attendance'); revalidatePath('/my-hr'); revalidatePath('/hr/leaves') }

export async function editTimesAction(input: { userId: string; day: string; checkIn?: string | null; checkOut?: string | null; breakOut?: string | null; breakIn?: string | null; reason?: string | null }) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => editTimes(tx, actor, input)))
  if (r.ok) fresh()
  return r
}

/** Many old days at once: each day's shift times, or the times given (Staff Attendance -> Set times for many). */
export async function bulkSetTimesAction(input: { userIds: string[]; from: string; to: string; mode: 'shift' | 'custom'; checkIn?: string | null; checkOut?: string | null; onlyEmpty?: boolean; reason?: string | null }) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => bulkSetTimes(tx, actor, input)))
  if (r.ok) fresh()
  return r
}

/** Season timings (HR rules & holidays): add or change one. */
export async function saveSeasonAction(input: SeasonInput) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => saveSeason(tx, actor, input)))
  if (r.ok) fresh()
  return r
}

export async function deleteSeasonAction(id: string) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => deleteSeason(tx, actor, id)))
  if (r.ok) fresh()
  return r
}

/** Puts employees on (or takes them off) season timings. */
export async function setFollowSeasonAction(input: { userIds: string[]; follow: boolean }) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => setFollowSeason(tx, actor, input)))
  if (r.ok) fresh()
  return r
}

export async function deleteDayAction(input: { userId: string; day: string }) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => deleteDay(tx, actor, input)))
  if (r.ok) fresh()
  return r
}

export async function resetAttendanceAction(input: { branchId: string; from: string | null; confirm?: string }) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => resetAttendance(tx, actor, input)))
  if (r.ok) { fresh(); revalidatePath('/hr/payroll') }
  return r
}

export async function markPresentAction(input: { userId: string; day: string; reason: string; undo?: boolean }) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => markPresent(tx, actor, input)))
  if (r.ok) fresh()
  return r
}

export async function manualTapAction(userId: string) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => manualTap(tx, actor, userId)))
  if (r.ok) fresh()
  return r
}

export async function saveHrRulesAction(input: { branchId: string; weeklyOff?: number[]; paidLeavesYear?: number; graceMins?: number; leaveRecommenders?: string[]; shortLeaveHours?: number }) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => saveRules(tx, actor, input)))
  if (r.ok) fresh()
  return r
}

export async function addHolidayAction(input: { branchId: string | null; day: string; name: string; everyBranch?: boolean }) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, async (tx) => { await addHoliday(tx, actor, input) }))
  if (r.ok) fresh()
  return r
}

export async function deleteHolidayAction(id: string) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => deleteHoliday(tx, actor, id)))
  if (r.ok) fresh()
  return r
}

export async function attendanceSheetAction(input: { from?: string; to?: string; branchId?: string | null; userId?: string | null; q?: string }) {
  const { actor } = await getActor()
  return run(() => withTenant(actor, (tx) => attendanceSheet(tx, actor, input)))
}

export async function employeeMonthAction(userId: string, ym: string) {
  const { actor } = await getActor()
  return run(() => withTenant(actor, (tx) => employeeMonth(tx, actor, userId, ym)))
}

/** One employee's month as a detailed sheet (themself, or "Download" on Staff Attendance). */
export async function employeeMonthSheetAction(userId: string, ym: string) {
  const { actor } = await getActor()
  return run(() => withTenant(actor, (tx) => employeeMonthSheet(tx, actor, userId, ym)))
}

/** The kiosk: FormData with who (code, card or e-mail), photo (JPEG, at most 1 MB), lat and lng. */
export async function kioskTapAction(form: FormData): Promise<KioskResult> {
  const { actor } = await getActor()
  const photo = form.get('photo')
  const num = (k: string) => { const v = form.get(k); const n = v === null || v === '' ? NaN : Number(v); return Number.isFinite(n) ? n : null }
  try {
    const file = photo instanceof Blob && photo.size > 0 ? photo : null
    if (file && file.size > 1024 * 1024) return { ok: false, message: 'The picture is too large. Please try again.' }
    const buf = file ? Buffer.from(await file.arrayBuffer()) : null
    // the kiosk works only on a tablet head office has approved
    const key = pickTabletKey((await cookies()).get(TABLET_COOKIE)?.value, String(form.get('device') ?? ''))
    const device = await withSystem((sys) => approvedDevice(sys, actor, key))
    const r = await withTenant(actor, (tx) => kioskTap(tx, actor, { who: String(form.get('who') ?? ''), photo: buf, mime: file?.type ?? null, lat: num('lat'), lng: num('lng'), deviceId: device.id }))
    if (r.ok) revalidatePath('/hr/attendance')
    return r
  } catch (e) {
    return { ok: false, message: userMessage(e, 'Something went wrong. Please try again.', 'action.error') }
  }
}

/** Settings -> Reset HR data (head office). */
export async function resetHrDataAction(input: { branchId: string; from: string; confirm: string; parts: ResetParts }) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => resetHrData(tx, actor, input)))
  if (r.ok) { fresh(); revalidatePath('/hr/payroll'); revalidatePath('/tasks'); revalidatePath('/weekly-reports'); revalidatePath('/settings') }
  return r
}
