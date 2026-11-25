'use server'
// Payroll (modules/hr/payroll.ts): thin server actions, as in app/hr-leave-actions.ts.
import { revalidatePath } from 'next/cache'
import { getActor } from '@/lib/auth/current'
import { withTenant, type Actor, type Tx } from '@/lib/db/withTenant'
import { userMessage } from '@/lib/errors'
import { adjustPayslip, deletePayroll, lockPayroll, payrollSheet, payslipDesign, preparePayroll, saveLateRules, savePayrollRules, savePayslipCompany, saveSalary, salaryOf, setPayslipStamp, unlockPayroll, type AdjustInput, type LateRuleInput, type PayDays, type PayScope, type SalaryInput } from '@/modules/hr/payroll'

type ActionResult<T = undefined> = { ok: true; data?: T } | { ok: false; error: string }
async function run<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() }
  } catch (e) {
    const zod = (e as { issues?: { message: string }[] }).issues
    return { ok: false, error: zod?.[0]?.message ?? userMessage(e, 'Something went wrong. Please try again.', 'action.error') }
  }
}
/** Payroll changes the Payroll page and the payslips in My HR. */
const fresh = () => { revalidatePath('/hr/payroll'); revalidatePath('/my-hr') }
const act = async <T>(fn: (tx: Tx, actor: Actor) => Promise<T>) => {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => fn(tx, actor)))
  if (r.ok) fresh()
  return r
}

export async function saveSalaryAction(input: SalaryInput) { return act((tx, a) => saveSalary(tx, a, input)) }
export async function salaryOfAction(userId: string) { return act((tx, a) => salaryOf(tx, a, userId)) }
export async function savePayrollRulesAction(input: { branchId?: string | null; payDays: PayDays; latesPerHalfDay: number }) { return act((tx, a) => savePayrollRules(tx, a, input)) }
export async function saveLateRulesAction(input: { branchId?: string | null; rules: LateRuleInput[] }) { return act((tx, a) => saveLateRules(tx, a, input)) }
export async function preparePayrollAction(input: { month: string; branchId?: string | null; scope?: PayScope }) { return act((tx, a) => preparePayroll(tx, a, input)) }
export async function adjustPayslipAction(input: AdjustInput) { return act((tx, a) => adjustPayslip(tx, a, input)) }
export async function lockPayrollAction(id: string) { return act((tx, a) => lockPayroll(tx, a, id)) }
export async function unlockPayrollAction(id: string, reason: string) { return act((tx, a) => unlockPayroll(tx, a, id, reason)) }
export async function deletePayrollAction(id: string) { return act((tx, a) => deletePayroll(tx, a, id)) }

export async function payrollSheetAction(input: { month?: string | null; branchId?: string | null; scope?: PayScope }) {
  const { actor } = await getActor()
  return run(() => withTenant(actor, (tx) => payrollSheet(tx, actor, input)))
}

/** Payroll → Payslip design: the letterhead company and the stamp of the branch's salary slips. */
export async function payslipDesignAction(branchId?: string | null) {
  const { actor } = await getActor()
  return run(() => withTenant(actor, (tx) => payslipDesign(tx, actor, { branchId })))
}
export async function savePayslipCompanyAction(input: { branchId?: string | null; companyId: string | null }) { return act((tx, a) => savePayslipCompany(tx, a, input)) }
/** The stamp picture (form field "stamp"); "remove" takes it away. */
export async function setPayslipStampAction(form: FormData) {
  const f = form.get('stamp')
  const branchId = String(form.get('branchId') ?? '') || null
  const bytes = form.get('remove') ? null : f instanceof File && f.size ? Buffer.from(await f.arrayBuffer()) : undefined
  if (bytes === undefined) return { ok: false as const, error: 'Pick the stamp picture (PNG or JPG)' }
  return act((tx, a) => setPayslipStamp(tx, a, { branchId, bytes }))
}
