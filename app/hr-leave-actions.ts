'use server'
// Leaves (modules/hr/leaves.ts): thin server actions, as in app/expense-actions.ts.
import { revalidatePath } from 'next/cache'
import { getActor } from '@/lib/auth/current'
import { withTenant } from '@/lib/db/withTenant'
import { userMessage } from '@/lib/errors'
import { applyLeave, cancelLeave, cancelSpecialLeave, decideLeave, employeeLeaveSetup, giveSpecialLeave, recommendLeave, saveEmployeeLeaveSetup, saveLeaveType, type LeaveInput, type LeaveSetupInput, type LeaveTypeInput, type SpecialLeaveInput } from '@/modules/hr/leaves'

type ActionResult<T = undefined> = { ok: true; data?: T } | { ok: false; error: string }
async function run<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() }
  } catch (e) {
    const zod = (e as { issues?: { message: string }[] }).issues
    return { ok: false, error: zod?.[0]?.message ?? userMessage(e, 'Something went wrong. Please try again.', 'action.error') }
  }
}
/** A leave changes My HR, Leaves and the staff attendance calendar. */
const fresh = () => { revalidatePath('/my-hr'); revalidatePath('/hr/leaves'); revalidatePath('/hr/attendance') }

export async function applyLeaveAction(input: LeaveInput) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => applyLeave(tx, actor, input)))
  if (r.ok) fresh()
  return r
}

export async function cancelLeaveAction(id: string) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => cancelLeave(tx, actor, id)))
  if (r.ok) fresh()
  return r
}

export async function decideLeaveAction(id: string, approve: boolean, note?: string | null) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => decideLeave(tx, actor, id, approve, note)))
  if (r.ok) fresh()
  return r
}

/** One's word on a leave as a role of the leave chain (allow / not allow). */
export async function recommendLeaveAction(input: { leaveId: string; role: string; allow: boolean; note?: string | null }) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => recommendLeave(tx, actor, input)))
  if (r.ok) fresh()
  return r
}

export async function saveLeaveTypeAction(input: LeaveTypeInput) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => saveLeaveType(tx, actor, input)))
  if (r.ok) fresh()
  return r
}

/** An employee's own leave setup (HR → Employees → the employee → Leaves). */
export async function employeeLeaveSetupAction(userId: string) {
  const { actor } = await getActor()
  return run(() => withTenant(actor, (tx) => employeeLeaveSetup(tx, actor, userId)))
}

export async function saveEmployeeLeaveSetupAction(userId: string, input: LeaveSetupInput) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => saveEmployeeLeaveSetup(tx, actor, userId, input)))
  if (r.ok) { fresh(); revalidatePath('/hr/employees') }
  return r
}

/** HR gives a special leave (days, or some hours on one day), approved at once. */
export async function giveSpecialLeaveAction(input: SpecialLeaveInput) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => giveSpecialLeave(tx, actor, input)))
  if (r.ok) fresh()
  return r
}

export async function cancelSpecialLeaveAction(id: string) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => cancelSpecialLeave(tx, actor, id)))
  if (r.ok) fresh()
  return r
}
