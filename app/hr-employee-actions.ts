'use server'
// HR → Employees (modules/hr/employees.ts): thin server actions, as in app/expense-actions.ts.
import { eq } from 'drizzle-orm'
import { revalidatePath } from 'next/cache'
import { deleteEmployeeFile, employeeFile, savePersonal, type PersonalInput } from '@/modules/hr/file'
import { getActor } from '@/lib/auth/current'
import { appOrigin } from '@/lib/app-url'
import { branchEmailBlock } from '@/lib/config/store'
import { branches, roles } from '@/lib/db/schema'
import { withSystem, withTenant } from '@/lib/db/withTenant'
import { userMessage } from '@/lib/errors'
import { mailLogins } from '@/modules/branches/welcome'
import {
  approveReader, assignCard, createEmployee, dismissUnknownCard, listShiftDays, listUnknownCards, removeReader, renameReader, revokeReader,
  setEmployeeActive, setShiftDays, updateEmployee, type NewLoginInput, type ProfileInput, switchOffLeavers, setHeadOffice } from '@/modules/hr/employees'

type ActionResult<T = undefined> = { ok: true; data?: T } | { ok: false; error: string }
async function run<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() }
  } catch (e) {
    const zod = (e as { issues?: { message: string }[] }).issues
    return { ok: false, error: zod?.[0]?.message ?? userMessage(e, 'Something went wrong. Please try again.', 'action.error') }
  }
}
const fresh = () => { revalidatePath('/hr/employees'); revalidatePath('/hr/attendance') }

export type NewEmployeeResult = { status: 'profile' | 'emailed' | 'show' | 'pending_activation'; email?: string; tempPassword?: string; error?: string }

export async function createEmployeeAction(input: { newLogin: NewLoginInput; branchId?: string | null; profile: ProfileInput; roles?: string[] | null }): Promise<ActionResult<NewEmployeeResult>> {
  const { actor } = await getActor()
  const block = await branchEmailBlock(actor)
  if (block) return { ok: false, error: block }
  const r = await run(() => withTenant(actor, async (tx) => {
    const made = await createEmployee(tx, actor, input)
    const [b] = await tx.select().from(branches).where(eq(branches.id, made.branchId))
    const names = Object.fromEntries((await tx.select({ key: roles.key, name: roles.name }).from(roles)).map((x) => [x.key, x.name]))
    return { made, b, names }
  }))
  if (!r.ok) return r
  fresh()
  const { made, b, names } = r.data!
  if (!made.login) return { ok: true, data: { status: 'profile' } }
  if (b && b.status !== 'active') return { ok: true, data: { status: 'pending_activation', email: made.login.email } }
  const [m] = await mailLogins(b ?? null, [{ userId: made.userId, ...made.login }], names, await appOrigin())
  return { ok: true, data: m.emailed ? { status: 'emailed', email: m.email } : { status: 'show', email: m.email, tempPassword: made.login.password, error: m.error } }
}

/** Head office takes an employee under itself (or gives them back to the branch). */
export async function setHeadOfficeAction(userId: string, on: boolean) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => setHeadOffice(tx, actor, userId, on)))
  if (r.ok) { fresh(); revalidatePath('/hr/payroll'); revalidatePath('/hr/leaves') }
  return r
}

export async function updateEmployeeAction(userId: string, profile: ProfileInput) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => updateEmployee(tx, actor, userId, profile)))
  if (r.ok) fresh()
  // a last working day already past: the login goes off now (the daily job would do it tonight)
  if (r.ok) await withSystem((sys) => switchOffLeavers(sys, { userId })).catch(() => null)
  return r
}

export async function assignCardAction(userId: string, card: string) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => assignCard(tx, actor, userId, card)))
  if (r.ok) fresh()
  return r
}

export async function setEmployeeActiveAction(userId: string, active: boolean) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => setEmployeeActive(tx, actor, userId, active)))
  if (r.ok) fresh()
  return r
}

export async function listShiftDaysAction(userId: string, from: string) {
  const { actor } = await getActor()
  return run(() => withTenant(actor, (tx) => listShiftDays(tx, actor, userId, from)))
}

export async function setShiftDaysAction(input: { userId: string; from: string; to: string; start?: string; end?: string; breakStart?: string | null; breakEnd?: string | null; reset?: boolean }) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => setShiftDays(tx, actor, input)))
  if (r.ok) fresh()
  return r
}

export async function listUnknownCardsAction() {
  const { actor } = await getActor()
  return run(() => withTenant(actor, (tx) => listUnknownCards(tx, actor)))
}

export async function dismissUnknownCardAction(card: string) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => dismissUnknownCard(tx, actor, card)))
  if (r.ok) revalidatePath('/hr/employees')
  return r
}

export async function approveReaderAction(id: string, branchId?: string | null) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => approveReader(tx, actor, id, branchId)))
  if (r.ok) revalidatePath('/hr/employees')
  return r
}

export async function renameReaderAction(id: string, name: string) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => renameReader(tx, actor, id, name)))
  if (r.ok) revalidatePath('/hr/employees')
  return r
}

export async function revokeReaderAction(id: string) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => revokeReader(tx, actor, id)))
  if (r.ok) revalidatePath('/hr/employees')
  return r
}

export async function removeReaderAction(id: string) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => removeReader(tx, actor, id)))
  if (r.ok) revalidatePath('/hr/employees')
  return r
}

// ---- the employee file (modules/hr/file.ts): personal details and documents (See personal details) ----

export async function employeeFileAction(userId: string) {
  const { actor } = await getActor()
  return run(() => withTenant(actor, (tx) => employeeFile(tx, actor, userId)))
}

export async function savePersonalAction(userId: string, input: PersonalInput) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => savePersonal(tx, actor, userId, input)))
  if (r.ok) { revalidatePath('/hr/employees'); revalidatePath('/my-hr') }
  return r
}

export async function deleteEmployeeFileAction(id: string) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => deleteEmployeeFile(tx, actor, id)))
  if (r.ok) { revalidatePath('/hr/employees'); revalidatePath('/my-hr') }
  return r
}
