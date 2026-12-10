import { createExpenseAction } from '@/app/expense-actions'
import { withTenant } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'
import { listBranches } from '@/modules/branches/service'
import { cachedCatalogs } from '@/modules/catalog/service'
import { budgetStatus } from '@/modules/expenses/budgets'
import { expenseReport, listExpenseCategories, MAX_EXPENSE_FILE_BYTES, MAX_EXPENSE_FILES, uploadExpenseFile } from '@/modules/expenses/service'
import { AppError, unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

const ISO = /^\d{4}-\d{2}-\d{2}$/
const SIZE = 25

// Staff app → Expenses: money going out in a period (this month by default), by category and branch, with each
// expense's proof, the net profit and this month's budgets, as the panel's Expenses page shows them (same report, same
// rules). ?from=&to= (YYYY-MM-DD, India), ?branch= (head office: a branch id, or "all"), ?category=, ?q=, ?page= (0 = first).
export const GET = staffRoute('Expenses', async ({ ctx: { actor, ok, isSuper }, url }) => {
  const sp = url.searchParams
  const t = todayIST()
  const qf = sp.get('from') ?? '', qt = sp.get('to') ?? ''
  // the period as the panel page reads it
  const from = ISO.test(qf) && qf <= t ? qf : `${t.slice(0, 8)}01`
  const to = ISO.test(qt) && qt >= from && qt <= t ? qt : t
  const branch = sp.get('branch') ?? ''
  const branchId = isSuper ? (branch === 'all' ? null : branch || actor.branchId || null) : null
  const categoryId = sp.get('category') || null
  const q = (sp.get('q') ?? '').trim().slice(0, 100) || null
  const page = Math.max(0, Math.floor(Number(sp.get('page')) || 0))
  const d = await withTenant(actor, async (tx) => ({
    report: await expenseReport(tx, actor, { from, to, branchId, categoryId, q, page }, SIZE),
    categories: await listExpenseCategories(tx, actor),
    catalogs: await cachedCatalogs(tx),
    budgets: await budgetStatus(tx, actor, { branchId: isSuper ? branchId ?? undefined : undefined }),
    branches: isSuper ? await listBranches(tx) : [],
  }))
  return plain({
    today: t, branchId: branchId ?? '', categoryId: categoryId ?? '', q: q ?? '',
    report: d.report, budgets: d.budgets,
    categories: d.categories, paymentModes: d.catalogs.paymentModes,
    branches: d.branches.map((b) => ({ id: b.id, name: b.name })), isSuper, me: actor.userId,
    maxFiles: MAX_EXPENSE_FILES, maxFileBytes: MAX_EXPENSE_FILE_BYTES,
    can: { create: ok('create', 'expense'), update: ok('update', 'expense'), delete: ok('delete', 'expense'), collection: ok('read', 'fee') || ok('money', 'report') },
  })
})

// Staff app → Add expense: the panel's own add step (createExpenseAction, then each proof as /api/expense-files takes
// it). Multipart: branchId (head office; empty = head office's own), categoryId, amount (rupees), spentOn, paidTo, modeId,
// otherLabel, remark, and any number of "proof" files (5 MB each, 10 at most). The expense is saved first; a proof that
// cannot be stored is reported back, as in the panel ("Saved, but some proof was not uploaded").
export const POST = staffRoute('Expenses', async ({ req, ctx: { actor, isSuper } }) => {
  const len = req.headers.get('content-length')
  if (len && Number(len) > MAX_EXPENSE_FILES * MAX_EXPENSE_FILE_BYTES + 256 * 1024) throw new AppError(413, 'The proof files are too large (5 MB each at most)')
  const fd = await req.formData().catch(() => null)
  if (!fd) throw new AppError(400, 'Send the expense as a form', 'bad_request')
  const text = (k: string) => { const v = fd.get(k); return typeof v === 'string' && v.trim() !== '' ? v.trim() : null }
  const files = fd.getAll('proof').filter((f): f is File => f instanceof File && f.size > 0)
  if (files.length > MAX_EXPENSE_FILES) throw new AppError(400, `At most ${MAX_EXPENSE_FILES} files per expense`)
  const big = files.find((f) => f.size > MAX_EXPENSE_FILE_BYTES)
  if (big) throw new AppError(413, `${big.name} is larger than 5 MB`)
  const created = unwrap(await createExpenseAction({
    branchId: isSuper ? text('branchId') : undefined,
    categoryId: text('categoryId') ?? '', amount: text('amount') ?? '', spentOn: text('spentOn') ?? '',
    paidTo: text('paidTo'), modeId: text('modeId'), otherLabel: text('otherLabel'), remark: text('remark') ?? '',
  }))!
  const errors: string[] = []
  for (const f of files) {
    try {
      const bytes = Buffer.from(await f.arrayBuffer())
      await withTenant(actor, (tx) => uploadExpenseFile(tx, actor, { expenseId: created.id, fileName: f.name, bytes }))
    } catch (e) { errors.push(`${f.name}: ${e instanceof Error ? e.message : 'upload failed'}`) }
  }
  return plain({ id: created.id, budget: created.budget, fileErrors: errors })
})
