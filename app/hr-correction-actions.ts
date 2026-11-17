'use server'
// Attendance corrections and the monthly summary (modules/hr/corrections.ts): thin server actions, as in app/expense-actions.ts.
import { revalidatePath } from 'next/cache'
import { getActor } from '@/lib/auth/current'
import { withTenant } from '@/lib/db/withTenant'
import { userMessage } from '@/lib/errors'
import { cancelCorrection, decideCorrection, monthlySummarySheet, requestCorrection } from '@/modules/hr/corrections'

type ActionResult<T = undefined> = { ok: true; data?: T } | { ok: false; error: string }
async function run<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() }
  } catch (e) {
    const zod = (e as { issues?: { message: string }[] }).issues
    return { ok: false, error: zod?.[0]?.message ?? userMessage(e, 'Something went wrong. Please try again.', 'action.error') }
  }
}
const fresh = () => { revalidatePath('/hr/attendance'); revalidatePath('/my-hr') }

export async function requestCorrectionAction(input: { day: string; checkIn?: string | null; checkOut?: string | null; reason: string }) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => requestCorrection(tx, actor, input)))
  if (r.ok) fresh()
  return r
}

export async function cancelCorrectionAction(id: string) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => cancelCorrection(tx, actor, id)))
  if (r.ok) fresh()
  return r
}

export async function decideCorrectionAction(input: { id: string; approve: boolean; note?: string | null }) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => decideCorrection(tx, actor, input)))
  if (r.ok) fresh()
  return r
}

export async function monthlySummarySheetAction(input: { month?: string | null; branchId?: string | null }) {
  const { actor } = await getActor()
  return run(() => withTenant(actor, (tx) => monthlySummarySheet(tx, actor, input)))
}
