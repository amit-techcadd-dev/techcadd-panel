export const dynamic = 'force-dynamic'
import { ExpensesPanel } from '@/components/expenses-panel'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'
import { cachedCatalogs } from '@/modules/catalog/service'
import { expenseReport, listExpenseCategories } from '@/modules/expenses/service'
import { budgetStatus } from '@/modules/expenses/budgets'
import { cookies } from 'next/headers'
import { pageSize, ROWS_COOKIE } from '@/lib/list-query'

const ISO = /^\d{4}-\d{2}-\d{2}$/

// Expenses: money going out (this month unless another period is picked), by category and branch, with the proof; and
// the net profit (fees collected - expenses). Period and filters live in the address, as on Collections.
export default async function Page({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; branch?: string; category?: string; q?: string; page?: string; size?: string }> }) {
  const { actor, isSuper, branches, ok } = await requirePage('Expenses')
  const sp = await searchParams
  const t = todayIST()
  const from = sp.from && ISO.test(sp.from) && sp.from <= t ? sp.from : `${t.slice(0, 8)}01`
  const to = sp.to && ISO.test(sp.to) && sp.to >= from && sp.to <= t ? sp.to : t
  // head office: every branch (and its own expenses) or one; branch staff: their own branch
  // Working in one branch (top bar), the page opens on it; "All branches" is ?branch=all.
  const branchId = isSuper ? (sp.branch === 'all' ? null : sp.branch || actor.branchId || null) : null
  // rows per page: the address, else the browser's choice (cookie), else 25
  const size = pageSize({ size: Number(sp.size ?? (await cookies()).get(ROWS_COOKIE)?.value ?? 25) })
  const d = await withTenant(actor, async (tx) => ({
    report: await expenseReport(tx, actor, { from, to, branchId, categoryId: sp.category || null, q: sp.q || null, page: Math.max(0, Number(sp.page ?? 1) - 1) }, size),
    categories: await listExpenseCategories(tx, actor),
    catalogs: await cachedCatalogs(tx),
    // this month's budgets: one branch picked (head office) or the person's branch; head office over all: every one
    budgets: await budgetStatus(tx, actor, { branchId: isSuper ? branchId ?? undefined : undefined }),
    // the "Set budgets" form: head office may pick any branch, so it gets every branch's budgets
    allBudgets: isSuper && branchId ? await budgetStatus(tx, actor) : null,
  }))
  return (
    <ExpensesPanel
      report={d.report} today={t} branchId={branchId ?? ''} categoryId={sp.category ?? ''} q={sp.q ?? ''}
      budgets={d.budgets} allBudgets={d.allBudgets ?? d.budgets} month={t.slice(0, 7)}
      categories={d.categories} paymentModes={d.catalogs.paymentModes} isSuper={isSuper} me={actor.userId}
      branches={isSuper ? branches.map((b) => ({ id: b.id, name: b.name })) : []} actingBranchId={actor.branchId}
      can={{ create: ok('create', 'expense'), update: ok('update', 'expense'), delete: ok('delete', 'expense'), categories: isSuper && ok('categories', 'expense'), budget: ok('budget', 'expense'), collection: ok('read', 'fee') || ok('money', 'report') }}
    />
  )
}
