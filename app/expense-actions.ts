'use server'
// Expenses (modules/expenses/service.ts): thin server actions, as in app/actions.ts. Proof files are uploaded through
// POST /api/expense-files and opened at /expense-files/<id>.
import { revalidatePath } from 'next/cache'
import { getActor } from '@/lib/auth/current'
import { withTenant } from '@/lib/db/withTenant'
import { userMessage } from '@/lib/errors'
import {
  createExpense, deleteExpense, deleteExpenseFile, saveExpenseCategory, setExpenseCategoryActive, updateExpense, type ExpenseInput,
} from '@/modules/expenses/service'
import { saveBudgets } from '@/modules/expenses/budgets'

type ActionResult<T = undefined> = { ok: true; data?: T } | { ok: false; error: string }
async function run<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() }
  } catch (e) {
    const zod = (e as { issues?: { message: string }[] }).issues
    return { ok: false, error: zod?.[0]?.message ?? userMessage(e, 'Something went wrong. Please try again.', 'action.error') }
  }
}
/** Expenses change the net profit shown on the dashboard, Collections and Graphs too. */
const fresh = () => { revalidatePath('/expenses'); revalidatePath('/dashboard'); revalidatePath('/collection'); revalidatePath('/graphs') }

export async function createExpenseAction(input: ExpenseInput) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => createExpense(tx, actor, input)))
  if (r.ok) fresh()
  return r
}

export async function updateExpenseAction(id: string, input: ExpenseInput) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => updateExpense(tx, actor, id, input)))
  if (r.ok) fresh()
  return r
}

export async function deleteExpenseAction(id: string) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => deleteExpense(tx, actor, id)))
  if (r.ok) fresh()
  return r
}

export async function deleteExpenseFileAction(id: string) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => deleteExpenseFile(tx, actor, id)))
  if (r.ok) revalidatePath('/expenses')
  return r
}

export async function saveExpenseCategoryAction(input: { id?: string | null; name: string; sortOrder?: number }) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => saveExpenseCategory(tx, actor, input)))
  if (r.ok) revalidatePath('/expenses')
  return r
}

export async function setExpenseCategoryActiveAction(id: string, active: boolean) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => setExpenseCategoryActive(tx, actor, id, active)))
  if (r.ok) revalidatePath('/expenses')
  return r
}

export async function saveBudgetsAction(input: { branchId: string | null; amounts: Record<string, number> }) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => saveBudgets(tx, actor, input)))
  if (r.ok) fresh()
  return r
}
