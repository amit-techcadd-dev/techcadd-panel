// Expenses: money going out of a branch (rent, salaries, bills…), each in a category, with its amount, the day it was
// spent, a remark and any proof (bills, receipts). Collections minus expenses = net profit (dashboard, Collections,
// Graphs). Branch scope, "own work only" and each tick (read / create / update / delete) are enforced by RLS (migration
// 0110); this layer checks the same ticks first, so the message is plain, and keeps the proof files safe.
import { createHash } from 'crypto'
import { eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import { audit } from '@/lib/audit'
import { assertCan, can } from '@/lib/auth/permissions'
import { expenseCategories, expenseFiles, expenses } from '@/lib/db/schema'
import type { Actor, Tx } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'
import { sniffMime } from '@/modules/documents/service'
import { archiveRow } from '@/modules/ops/archive'
import { budgetOf, type BudgetRow } from './budgets'

export const MAX_EXPENSE_FILE_BYTES = 5 * 1024 * 1024
export const MAX_EXPENSE_FILES = 10
export const EXPENSE_ROWS = 500
const ISO = /^\d{4}-\d{2}-\d{2}$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const uuidOrNull = (v: string | null | undefined) => (v && UUID.test(v) ? v : null)
const isSuper = (actor: Actor) => actor.role === 'super_admin'

/** Whether this person sees expenses (and so the net profit next to the collection). */
export const seesExpenses = (actor: Actor) => actor.role !== 'student' && can(actor, 'read', 'expense')

// ---- categories ---------------------------------------------------------------------------------------------------
export type ExpenseCategory = { id: string; name: string; sortOrder: number; isActive: boolean; used: number }

export async function listExpenseCategories(tx: Tx, actor: Actor): Promise<ExpenseCategory[]> {
  if (!can(actor, 'read', 'expense') && !can(actor, 'categories', 'expense')) throw new Error('Forbidden: read expense')
  const rows = (await tx.execute<{ id: string; name: string; sort_order: number; is_active: boolean; used: number }>(sql`
    select c.id, c.name, c.sort_order, c.is_active, (select count(*)::int from expenses e where e.category_id = c.id) as used
    from expense_categories c order by c.is_active desc, c.sort_order, lower(c.name)`)).rows
  return rows.map((r) => ({ id: r.id, name: r.name, sortOrder: r.sort_order, isActive: r.is_active, used: Number(r.used) }))
}

const categoryInput = z.object({ name: z.string().trim().min(2, 'Give the category a name').max(60), sortOrder: z.coerce.number().int().min(0).max(999).default(50) })

function assertCategories(actor: Actor) {
  if (!isSuper(actor)) throw new Error('Only head office keeps the expense categories')
  assertCan(actor, 'categories', 'expense')
}

export async function saveExpenseCategory(tx: Tx, actor: Actor, raw: { id?: string | null; name: string; sortOrder?: number }) {
  assertCategories(actor)
  const input = categoryInput.parse(raw)
  const [dup] = await tx.select({ id: expenseCategories.id }).from(expenseCategories).where(sql`lower(${expenseCategories.name}) = lower(${input.name})`)
  if (dup && dup.id !== raw.id) throw new Error('There is already a category with this name')
  if (raw.id) {
    const [c] = await tx.update(expenseCategories).set({ name: input.name, sortOrder: input.sortOrder }).where(eq(expenseCategories.id, z.string().uuid().parse(raw.id))).returning({ id: expenseCategories.id })
    if (!c) throw new Error('Category not found')
    await audit(tx, actor, { action: 'update', entity: 'expense_category', entityId: c.id, after: input })
    return c
  }
  const [c] = await tx.insert(expenseCategories).values(input).returning({ id: expenseCategories.id })
  await audit(tx, actor, { action: 'create', entity: 'expense_category', entityId: c.id, after: input })
  return c
}

/** Switches a category off (kept on old expenses, no longer offered) or back on. */
export async function setExpenseCategoryActive(tx: Tx, actor: Actor, id: string, active: boolean) {
  assertCategories(actor)
  const [c] = await tx.update(expenseCategories).set({ isActive: active }).where(eq(expenseCategories.id, z.string().uuid().parse(id))).returning({ id: expenseCategories.id })
  if (!c) throw new Error('Category not found')
  await audit(tx, actor, { action: active ? 'activate' : 'deactivate', entity: 'expense_category', entityId: c.id })
}

// ---- expenses -----------------------------------------------------------------------------------------------------
const expenseInput = z.object({
  /** head office only: the branch it was spent for (none = head office's own); branch staff: always their branch */
  branchId: z.string().uuid().nullable().optional(),
  categoryId: z.string().uuid('Choose a category'),
  amount: z.coerce.number().positive('Enter the amount').max(1e9, 'That amount is too large'), // rupees
  spentOn: z.string().regex(ISO, 'Choose the date'),
  paidTo: z.string().trim().max(120).optional().nullable(),
  /** the "Other" category: what it was (required there, ignored elsewhere) */
  otherLabel: z.string().trim().max(80).optional().nullable(),
  modeId: z.string().uuid().nullable().optional(),
  remark: z.string().trim().min(3, 'Write a remark: what the money was for').max(1000),
})
export type ExpenseInput = z.input<typeof expenseInput>

function clean(actor: Actor, raw: ExpenseInput) {
  const input = expenseInput.parse(raw)
  if (input.spentOn > todayIST()) throw new Error('The date cannot be in the future')
  if (input.spentOn < '2000-01-01') throw new Error('Choose a valid date')
  const branchId = isSuper(actor) ? input.branchId ?? null : actor.branchId
  if (!isSuper(actor) && !branchId) throw new Error('Pick your branch first')
  return {
    branchId, categoryId: input.categoryId, amount: Math.round(input.amount * 100), spentOn: input.spentOn,
    paidTo: input.paidTo?.trim() || null, modeId: input.modeId ?? null, remark: input.remark, otherLabel: input.otherLabel?.trim() || null,
  }
}

/** "Other" must say what it was; any other category keeps no such text. */
const isOther = (name: string) => /^others?$/i.test(name.trim())


async function checkCategory(tx: Tx, v: { categoryId: string; otherLabel: string | null }, allowId?: string) {
  const [c] = await tx.select({ id: expenseCategories.id, name: expenseCategories.name, active: expenseCategories.isActive }).from(expenseCategories).where(eq(expenseCategories.id, v.categoryId))
  if (!c) throw new Error('Choose a category')
  if (!c.active && c.id !== allowId) throw new Error('This category is switched off: choose another')
  if (!isOther(c.name)) v.otherLabel = null
  else if (!v.otherLabel || v.otherLabel.length < 2) throw new Error('For “Other”, write what the expense was for')
}

export async function createExpense(tx: Tx, actor: Actor, raw: ExpenseInput) {
  assertCan(actor, 'create', 'expense')
  const v = clean(actor, raw)
  await checkCategory(tx, v)
  const [e] = await tx.insert(expenses).values({ ...v, createdBy: actor.userId, updatedBy: actor.userId }).returning({ id: expenses.id })
  await audit(tx, actor, { action: 'create', entity: 'expense', entityId: e.id, after: v })
  return { id: e.id, budget: await budgetAfter(tx, actor, v) }
}

export async function updateExpense(tx: Tx, actor: Actor, id: string, raw: ExpenseInput) {
  assertCan(actor, 'update', 'expense')
  const [before] = await tx.select().from(expenses).where(eq(expenses.id, z.string().uuid().parse(id)))
  if (!before) throw new Error('Expense not found')
  const v = clean(actor, raw)
  if (!isSuper(actor)) v.branchId = before.branchId // a branch never moves an expense
  await checkCategory(tx, v, before.categoryId)
  await tx.update(expenses).set({ ...v, updatedBy: actor.userId, updatedAt: new Date() }).where(eq(expenses.id, before.id))
  // the proof follows the expense's branch
  if (v.branchId !== before.branchId) await tx.update(expenseFiles).set({ branchId: v.branchId }).where(eq(expenseFiles.expenseId, before.id))
  await audit(tx, actor, { action: 'update', entity: 'expense', entityId: before.id, before: { ...before, createdAt: undefined, updatedAt: undefined }, after: v })
  return { budget: await budgetAfter(tx, actor, v) }
}

/** The category's budget this month once the expense is in, when it is near or past it (for a warning); else null. */
async function budgetAfter(tx: Tx, actor: Actor, v: { branchId: string | null; categoryId: string; spentOn: string }): Promise<BudgetRow | null> {
  if (v.spentOn.slice(0, 7) !== todayIST().slice(0, 7)) return null
  const b = await budgetOf(tx, actor, v.branchId, v.categoryId)
  return b && b.state !== 'ok' ? b : null
}

export async function deleteExpense(tx: Tx, actor: Actor, id: string) {
  assertCan(actor, 'delete', 'expense')
  const [e] = (await tx.execute<{ id: string; amount: number; spent_on: string; category: string; remark: string; branch_id: string | null }>(sql`
    select e.id, e.amount, e.spent_on::text, case when e.other_label is not null then c.name || ': ' || e.other_label else c.name end as category, e.remark, e.branch_id from expenses e join expense_categories c on c.id = e.category_id
    where e.id = ${z.string().uuid().parse(id)}`)).rows
  if (!e) throw new Error('Expense not found')
  await archiveRow(tx, actor, {
    kind: 'expense', table: 'expenses', id: e.id, branchId: e.branch_id, children: [{ table: 'expense_files', col: 'expense_id' }],
    title: `Expense: ${e.category} ₹${(Number(e.amount) / 100).toLocaleString('en-IN')}`, detail: `${e.spent_on} · ${e.remark}`,
  })
  await tx.delete(expenses).where(eq(expenses.id, e.id))
  await audit(tx, actor, { action: 'delete', entity: 'expense', entityId: e.id, before: e })
}

// ---- proof files --------------------------------------------------------------------------------------------------
/** Who may add or remove proof: "Edit", or whoever added the expense (with "Add") for their own. */
async function assertMayTouchFiles(tx: Tx, actor: Actor, expenseId: string) {
  const [e] = await tx.select({ id: expenses.id, branchId: expenses.branchId, createdBy: expenses.createdBy }).from(expenses).where(eq(expenses.id, expenseId))
  if (!e) throw new Error('Expense not found')
  if (!can(actor, 'update', 'expense') && !(can(actor, 'create', 'expense') && e.createdBy === actor.userId)) throw new Error('Forbidden: update expense')
  return e
}

export async function uploadExpenseFile(tx: Tx, actor: Actor, raw: { expenseId: string; fileName: string; bytes: Buffer }) {
  const e = await assertMayTouchFiles(tx, actor, z.string().uuid().parse(raw.expenseId))
  const bytes = raw.bytes
  if (!bytes.length) throw new Error('The file is empty')
  if (bytes.length > MAX_EXPENSE_FILE_BYTES) throw new Error('Files must be 5 MB or smaller')
  const mime = sniffMime(bytes)
  if (!mime) throw new Error('The proof must be a picture (JPG, PNG, WebP) or a PDF')
  const [{ n }] = (await tx.execute<{ n: number }>(sql`select count(*)::int as n from expense_files where expense_id = ${e.id}`)).rows
  if (Number(n) >= MAX_EXPENSE_FILES) throw new Error(`At most ${MAX_EXPENSE_FILES} files per expense`)
  const fileName = (raw.fileName.trim() || 'proof').slice(0, 200).replace(/[\/\r\n"]/g, '_')
  const [f] = await tx.insert(expenseFiles).values({
    expenseId: e.id, branchId: e.branchId, fileName, mime, sizeBytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), data: bytes, uploadedBy: actor.userId,
  }).returning({ id: expenseFiles.id })
  await audit(tx, actor, { action: 'create', entity: 'expense_file', entityId: f.id, after: { expenseId: e.id, fileName, mime, sizeBytes: bytes.length } })
  return f
}

export async function deleteExpenseFile(tx: Tx, actor: Actor, id: string) {
  const [f] = await tx.select({ id: expenseFiles.id, expenseId: expenseFiles.expenseId, fileName: expenseFiles.fileName }).from(expenseFiles).where(eq(expenseFiles.id, z.string().uuid().parse(id)))
  if (!f) throw new Error('File not found')
  await assertMayTouchFiles(tx, actor, f.expenseId)
  await tx.delete(expenseFiles).where(eq(expenseFiles.id, f.id))
  await audit(tx, actor, { action: 'delete', entity: 'expense_file', entityId: f.id, before: f })
}

/** The file itself, for download. Not found = not visible to this person (another branch, or no "See"). */
export async function getExpenseFile(tx: Tx, actor: Actor, id: string) {
  if (!seesExpenses(actor) || !UUID.test(id)) return null
  const [f] = await tx.select().from(expenseFiles).where(eq(expenseFiles.id, id))
  return f ?? null
}

// ---- the list and its totals --------------------------------------------------------------------------------------
export type ExpenseQuery = { from: string; to: string; branchId?: string | null; categoryId?: string | null; q?: string | null; /** the page of rows (0 = first) */ page?: number }
export type ExpenseRow = {
  id: string; spentOn: string; amount: number; category: string; categoryId: string; otherLabel: string | null; branch: string | null; branchId: string | null
  paidTo: string | null; mode: string | null; modeId: string | null; remark: string; createdBy: string | null; createdById: string | null; createdAt: string
  files: { id: string; fileName: string; mime: string; sizeBytes: number }[]
}
export type ExpenseReport = {
  from: string; to: string; total: number; count: number
  /** fees collected in the same period and scope, and what is left: the net profit (collected - expenses) */
  collected: number; net: number
  by: 'day' | 'month'
  series: { key: string; spent: number; collected: number }[]
  byCategory: { name: string; total: number; count: number }[]
  byBranch: { name: string; total: number; count: number; collected: number }[]
  rows: ExpenseRow[]
  /** the page of `rows` (0 = first) and rows per page */
  page: number; size: number
  /** Only with a branch, category or search on: the same period's numbers without them (collected 0 for whoever does not see it). */
  unfiltered: { total: number; count: number; collected: number; net: number } | null
}

/** The scope of a query: head office all branches (and its own expenses) or one; branch staff their branch (RLS). */
const scope = (branchId: string | null, col = sql`e.branch_id`) => sql`(${branchId}::uuid is null or ${col} = ${branchId}::uuid)`

/** Day (or month) keys of a period, every one, so quiet days show as 0. */
export function periodKeys(from: string, to: string, by: 'day' | 'month') {
  const keys: string[] = []
  const cur = new Date(`${from}T00:00:00Z`), end = new Date(`${to}T00:00:00Z`)
  if (by === 'month') cur.setUTCDate(1)
  while (cur <= end) {
    keys.push(by === 'day' ? cur.toISOString().slice(0, 10) : cur.toISOString().slice(0, 7))
    if (by === 'day') cur.setUTCDate(cur.getUTCDate() + 1); else cur.setUTCMonth(cur.getUTCMonth() + 1)
  }
  return keys
}

/**
 * Expenses per day / month key (YYYY-MM-DD or YYYY-MM) in a period: what the money charts draw next to the collection.
 * Empty without "Expenses → See" (the database would show none anyway).
 */
export async function expenseSeries(tx: Tx, actor: Actor, q: { from: string; to: string; branchId: string | null; by: 'day' | 'month' }): Promise<Map<string, number>> {
  if (!seesExpenses(actor)) return new Map()
  const fmt = q.by === 'day' ? 'YYYY-MM-DD' : 'YYYY-MM'
  const rows = (await tx.execute<{ k: string; n: string }>(sql`
    select to_char(e.spent_on, ${fmt}) as k, sum(e.amount)::bigint as n from expenses e
    where e.spent_on between ${q.from}::date and ${q.to}::date and ${scope(q.branchId)} group by 1`)).rows
  return new Map(rows.map((r) => [r.k, Number(r.n)]))
}

/** The total spent in a period (0 without "Expenses → See"). */
export async function expenseTotal(tx: Tx, actor: Actor, q: { from: string; to: string; branchId: string | null }): Promise<number> {
  if (!seesExpenses(actor)) return 0
  const [r] = (await tx.execute<{ n: string }>(sql`select coalesce(sum(e.amount), 0)::bigint as n from expenses e where e.spent_on between ${q.from}::date and ${q.to}::date and ${scope(q.branchId)}`)).rows
  return Number(r?.n ?? 0)
}

/** Expenses per branch in a period (name → paise). */
export async function expenseByBranch(tx: Tx, actor: Actor, q: { from: string; to: string; branchId: string | null }): Promise<Map<string, number>> {
  if (!seesExpenses(actor)) return new Map()
  const rows = (await tx.execute<{ id: string | null; n: string }>(sql`
    select e.branch_id as id, sum(e.amount)::bigint as n from expenses e where e.spent_on between ${q.from}::date and ${q.to}::date and ${scope(q.branchId)} group by 1`)).rows
  return new Map(rows.map((r) => [r.id ?? 'head-office', Number(r.n)]))
}

export async function expenseReport(tx: Tx, actor: Actor, raw: ExpenseQuery, limit = EXPENSE_ROWS): Promise<ExpenseReport> {
  const page = Math.max(0, Math.floor(Number(raw.page) || 0))
  assertCan(actor, 'read', 'expense')
  if (!ISO.test(raw.from) || !ISO.test(raw.to) || raw.from > raw.to) throw new Error('Choose a valid period')
  const branchId = uuidOrNull(raw.branchId), categoryId = uuidOrNull(raw.categoryId)
  const text = raw.q?.trim().slice(0, 100) || null
  const like = text ? `%${text.replace(/[%_\\]/g, (c) => `\\${c}`)}%` : null
  const where = sql`e.spent_on between ${raw.from}::date and ${raw.to}::date and ${scope(branchId)}
    and (${categoryId}::uuid is null or e.category_id = ${categoryId}::uuid)
    and (${like}::text is null or e.remark ilike ${like} or e.paid_to ilike ${like} or c.name ilike ${like} or e.other_label ilike ${like})`
  // "Other" shows what it was: "Other: Diwali decoration"
  const catName = sql`case when e.other_label is not null then c.name || ': ' || e.other_label else c.name end`
  const from = sql`from expenses e join expense_categories c on c.id = e.category_id left join branches br on br.id = e.branch_id
    left join lookups m on m.id = e.mode_id left join users u on u.id = e.created_by`

  const days = Math.round((Date.parse(raw.to) - Date.parse(raw.from)) / 86400000) + 1
  const by: 'day' | 'month' = days > 62 ? 'month' : 'day'
  const fmt = by === 'day' ? 'YYYY-MM-DD' : 'YYYY-MM'

  const [tot] = (await tx.execute<{ total: string; count: string }>(sql`select coalesce(sum(e.amount), 0)::bigint as total, count(*)::int as count ${from} where ${where}`)).rows
  const spent = (await tx.execute<{ k: string; n: string }>(sql`select to_char(e.spent_on, ${fmt}) as k, sum(e.amount)::bigint as n ${from} where ${where} group by 1`)).rows
  const byCategory = (await tx.execute<{ name: string; total: string; count: string }>(sql`select ${catName} as name, sum(e.amount)::bigint as total, count(*)::int as count ${from} where ${where} group by 1 order by 2 desc`)).rows
  const byBranch = (await tx.execute<{ id: string | null; name: string; total: string; count: string }>(sql`
    select e.branch_id as id, coalesce(br.name, 'Head office') as name, sum(e.amount)::bigint as total, count(*)::int as count ${from} where ${where} group by 1, 2 order by 3 desc`)).rows

  // fees collected in the same period and scope (net profit), only for whoever sees fees or the money in reports
  const seesCollection = can(actor, 'read', 'fee') || can(actor, 'money', 'report')
  const ist = sql`(p.paid_at at time zone 'Asia/Kolkata')::date`
  const inScope = sql`(${branchId}::uuid is null and p.branch_id in (select id from branches where is_active) or p.branch_id = ${branchId}::uuid)`
  const col = seesCollection ? (await tx.execute<{ k: string; id: string; n: string }>(sql`
    select to_char(${ist}, ${fmt}) as k, p.branch_id as id, sum(p.amount)::bigint as n from v_live_payments p
    where ${ist} between ${raw.from}::date and ${raw.to}::date and ${inScope} group by 1, 2`)).rows : []
  const colByKey = new Map<string, number>(), colByBranch = new Map<string, number>()
  for (const r of col) { colByKey.set(r.k, (colByKey.get(r.k) ?? 0) + Number(r.n)); colByBranch.set(r.id, (colByBranch.get(r.id) ?? 0) + Number(r.n)) }
  const collected = [...colByKey.values()].reduce((a, b) => a + b, 0)

  const rows = (await tx.execute<Record<string, never>>(sql`
    select e.id, e.spent_on::text as spent_on, e.amount, ${catName} as category, e.category_id, e.other_label, br.name as branch, e.branch_id, e.paid_to, m.value as mode, e.mode_id,
      e.remark, u.name as created_by, e.created_by as created_by_id, e.created_at,
      coalesce((select json_agg(json_build_object('id', f.id, 'fileName', f.file_name, 'mime', f.mime, 'sizeBytes', f.size_bytes) order by f.uploaded_at)
        from expense_files f where f.expense_id = e.id), '[]'::json) as files
    ${from} where ${where} order by e.spent_on desc, e.created_at desc limit ${limit} offset ${page * limit}`)).rows

  const spentMap = new Map(spent.map((s) => [s.k, Number(s.n)]))
  const total = Number(tot.total)

  // With a branch, category or search on: the cards' numbers for the same period without them (RLS still scopes the rows;
  // the collection only for whoever sees it, as above). One query.
  let unfiltered: ExpenseReport['unfiltered'] = null
  if (branchId || categoryId || like) {
    const [u] = (await tx.execute<{ total: string; count: string; collected: string | null }>(sql`
      select coalesce(sum(e.amount), 0)::bigint as total, count(*)::int as count,
        ${seesCollection ? sql`(select coalesce(sum(p.amount), 0)::bigint from v_live_payments p where ${ist} between ${raw.from}::date and ${raw.to}::date and p.branch_id in (select id from branches where is_active))` : sql`null::bigint`} as collected
      from expenses e where e.spent_on between ${raw.from}::date and ${raw.to}::date`)).rows
    const uTotal = Number(u?.total ?? 0), uCollected = Number(u?.collected ?? 0)
    unfiltered = { total: uTotal, count: Number(u?.count ?? 0), collected: uCollected, net: uCollected - uTotal }
  }
  return {
    unfiltered,
    from: raw.from, to: raw.to, total, count: Number(tot.count), collected, net: collected - total, by, page, size: limit,
    series: periodKeys(raw.from, raw.to, by).map((k) => ({ key: k, spent: spentMap.get(k) ?? 0, collected: colByKey.get(k) ?? 0 })),
    byCategory: byCategory.map((r) => ({ name: r.name, total: Number(r.total), count: Number(r.count) })),
    byBranch: byBranch.map((r) => ({ name: r.name, total: Number(r.total), count: Number(r.count), collected: r.id ? colByBranch.get(r.id) ?? 0 : 0 })),
    rows: rows.map((r) => ({
      id: r.id, spentOn: r.spent_on, amount: Number(r.amount), category: r.category, categoryId: r.category_id, otherLabel: r.other_label, branch: r.branch, branchId: r.branch_id,
      paidTo: r.paid_to, mode: r.mode, modeId: r.mode_id, remark: r.remark, createdBy: r.created_by, createdById: r.created_by_id,
      createdAt: new Date(r.created_at).toISOString(), files: r.files ?? [],
    })),
  }
}

/** The rows of the download (same filters as the screen). */
export async function expenseExportRows(tx: Tx, actor: Actor, q: ExpenseQuery, limit: number) {
  assertCan(actor, 'export', 'expense')
  return (await expenseReport(tx, actor, q, limit)).rows
}

