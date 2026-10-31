// Monthly budgets per expense category (expense_budgets, migration 0112): a branch's standing amount for every month,
// set with Expenses → "Set budgets". What was spent in a month is set against it: 80% and up is "near", past 100% "over".
// The Expenses page, "My day" / the bell and the toast after saving an expense warn about it. RLS keeps a branch to its own.
import { and, eq, isNull, sql } from 'drizzle-orm'
import { z } from 'zod'
import { audit } from '@/lib/audit'
import { assertCan, can } from '@/lib/auth/permissions'
import { expenseBudgets } from '@/lib/db/schema'
import type { Actor, Tx } from '@/lib/db/withTenant'
import { monthIST } from '@/lib/ist'

export const NEAR_PCT = 80
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type BudgetRow = {
  branchId: string | null; branch: string; categoryId: string; category: string
  /** paise a month */ budget: number; /** spent in the month, paise */ spent: number; pct: number; state: 'ok' | 'near' | 'over'
}
export const budgetState = (spent: number, budget: number): BudgetRow['state'] => (spent > budget ? 'over' : spent * 100 >= budget * NEAR_PCT ? 'near' : 'ok')

/**
 * Every budget in scope and what was spent against it in `month` (YYYY-MM, this month by default). Head office: every
 * branch and its own, or one (`branchId`, '' = head office's own); a branch: its own (RLS). Most used first.
 */
export async function budgetStatus(tx: Tx, actor: Actor, q: { month?: string; branchId?: string | null } = {}): Promise<BudgetRow[]> {
  if (actor.role === 'student' || !can(actor, 'read', 'expense')) return []
  const month = q.month && MONTH.test(q.month) ? q.month : monthIST()
  const one = q.branchId === undefined || q.branchId === null ? null : q.branchId
  const head = one === '' // head office's own
  const branchId = one && UUID.test(one) ? one : null
  const rows = (await tx.execute<{ branch_id: string | null; branch: string | null; category_id: string; category: string; budget: string; spent: string }>(sql`
    select b.branch_id, br.name as branch, b.category_id, c.name as category, b.amount as budget,
      coalesce((select sum(e.amount) from expenses e where e.category_id = b.category_id and e.branch_id is not distinct from b.branch_id
        and to_char(e.spent_on, 'YYYY-MM') = ${month}), 0) as spent
    from expense_budgets b join expense_categories c on c.id = b.category_id left join branches br on br.id = b.branch_id
    where (${!head && !branchId} or (${head} and b.branch_id is null) or b.branch_id = ${branchId}::uuid)`)).rows
  return rows.map((r) => {
    const budget = Number(r.budget), spent = Number(r.spent)
    return { branchId: r.branch_id, branch: r.branch ?? 'Head office', categoryId: r.category_id, category: r.category, budget, spent, pct: Math.round((spent * 100) / budget), state: budgetState(spent, budget) }
  }).sort((a, b) => b.pct - a.pct || a.category.localeCompare(b.category))
}

/** One branch's budget of one category against what it spent this month (for the toast after saving an expense). */
export async function budgetOf(tx: Tx, actor: Actor, branchId: string | null, categoryId: string): Promise<BudgetRow | null> {
  return (await budgetStatus(tx, actor, { branchId: branchId ?? '' })).find((r) => r.categoryId === categoryId) ?? null
}

const budgetsInput = z.object({
  branchId: z.string().uuid().nullable(),
  /** category → rupees a month; 0 / empty takes the budget away */
  amounts: z.record(z.string().uuid(), z.coerce.number().min(0).max(1e9)),
})

/** Sets a branch's budgets (head office: any branch, or its own with branchId null; a branch: its own). */
export async function saveBudgets(tx: Tx, actor: Actor, raw: z.input<typeof budgetsInput>) {
  assertCan(actor, 'budget', 'expense')
  const input = budgetsInput.parse(raw)
  const branchId = actor.role === 'super_admin' ? input.branchId : actor.branchId
  if (actor.role !== 'super_admin' && !branchId) throw new Error('Pick your branch first')
  const same = (categoryId: string) => and(branchId ? eq(expenseBudgets.branchId, branchId) : isNull(expenseBudgets.branchId), eq(expenseBudgets.categoryId, categoryId))
  for (const [categoryId, rupees] of Object.entries(input.amounts)) {
    const amount = Math.round(rupees * 100)
    const [cur] = await tx.select({ id: expenseBudgets.id, amount: expenseBudgets.amount }).from(expenseBudgets).where(same(categoryId))
    if (!amount) { if (cur) await tx.delete(expenseBudgets).where(eq(expenseBudgets.id, cur.id)); continue }
    if (cur?.amount === amount) continue
    if (cur) await tx.update(expenseBudgets).set({ amount, updatedBy: actor.userId, updatedAt: new Date() }).where(eq(expenseBudgets.id, cur.id))
    else await tx.insert(expenseBudgets).values({ branchId, categoryId, amount, updatedBy: actor.userId })
  }
  await audit(tx, actor, { action: 'update', entity: 'expense_budget', entityId: branchId ?? undefined, after: input.amounts })
}
