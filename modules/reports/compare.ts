// Compare: works out the comparison charts people build (lib/panel/compare-spec.ts) and keeps each person's saved ones.
// Every figure comes from the same sources as Graphs and Expenses; RLS decides what counts (a branch sees its own),
// and each measure needs its own tick: counts Reports → See, money Reports → See money, expenses Expenses → See.
import { and, asc, eq, sql, type SQL } from 'drizzle-orm'
import { z } from 'zod'
import { can } from '@/lib/auth/permissions'
import { userCompareCharts } from '@/lib/db/schema'
import type { Actor, Tx } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'
import { NOT_TRANSFERRED_IN } from '@/lib/report-filters'
import { cleanSpec, MAX_SERIES, METRICS, resolvePeriod, type CompareSpec, type Metric } from '@/lib/panel/compare-spec'

export type CompareSeries = { name: string; values: number[]; total: number; /** the real date (or month) behind each point */ at: string[] }
export type CompareData = { labels: string[]; series: CompareSeries[]; money: boolean; note: string | null }

/** Whether this person may use a measure. */
export function mayUse(actor: Actor, metric: Metric) {
  if (actor.role === 'student') return false
  if (metric === 'expenses') return can(actor, 'read', 'expense')
  if (metric === 'net') return can(actor, 'read', 'expense') && (can(actor, 'money', 'report') || can(actor, 'read', 'fee'))
  if (METRICS[metric].money) return can(actor, 'money', 'report')
  return can(actor, 'read', 'report')
}
export const usableMetrics = (actor: Actor) => (Object.keys(METRICS) as Metric[]).filter((m) => mayUse(actor, m))

const IST = (col: string) => sql.raw(`(${col} at time zone 'Asia/Kolkata')::date`)
/** Per measure: where it comes from, its day, its branch, what is added up, and anything else it must meet. */
const SOURCE: Record<Exclude<Metric, 'net'>, { from: SQL; day: SQL; branch: SQL; value: SQL; where?: SQL }> = {
  collected: { from: sql`v_live_payments p`, day: IST('p.paid_at'), branch: sql`p.branch_id`, value: sql`sum(p.amount)` },
  expenses: { from: sql`expenses e`, day: sql`e.spent_on`, branch: sql`e.branch_id`, value: sql`sum(e.amount)` },
  fees_agreed: { from: sql`registrations r`, day: sql`r.enrollment_date`, branch: sql`r.branch_id`, value: sql`sum(r.total_fee)`, where: NOT_TRANSFERRED_IN },
  registrations: { from: sql`registrations r`, day: sql`r.enrollment_date`, branch: sql`r.branch_id`, value: sql`count(*)`, where: NOT_TRANSFERRED_IN },
  leads: { from: sql`enquiries q`, day: IST('q.created_at'), branch: sql`q.branch_id`, value: sql`count(*)` },
  visits: { from: sql`enquiries q`, day: IST('coalesce(q.visited_at, q.created_at)'), branch: sql`q.branch_id`, value: sql`count(*)`, where: sql`q.visited` },
  calls: { from: sql`calls c`, day: IST('c.called_at'), branch: sql`c.branch_id`, value: sql`count(*)` },
}

/** Day-by-day figures of a measure: key (branch id, 'head' for head office's own, or category id) → day → value. */
async function daily(tx: Tx, metric: Metric, from: string, to: string, scope: string[], split: 'branch' | 'category' | 'none'): Promise<Map<string, Map<string, number>>> {
  if (metric === 'net') {
    const [inn, out] = [await daily(tx, 'collected', from, to, scope, split), await daily(tx, 'expenses', from, to, scope, split)]
    for (const [k, days] of out) { const m = inn.get(k) ?? new Map<string, number>(); for (const [d, v] of days) m.set(d, (m.get(d) ?? 0) - v); inn.set(k, m) }
    return inn
  }
  const s = SOURCE[metric]
  const isExp = metric === 'expenses'
  // every branch: the active ones (and head office's own expenses); else the ones picked
  const ids = scope.filter((b) => b !== 'head'), head = scope.includes('head')
  const inScope = scope.length
    ? sql`(${s.branch} = any(${`{${ids.join(',')}}`}::uuid[]) or (${head} and ${s.branch} is null))` // ids: checked uuids (cleanSpec)
    : isExp ? sql`(${s.branch} is null or ${s.branch} in (select id from branches where is_active))` : sql`${s.branch} in (select id from branches where is_active)`
  const key = split === 'branch' ? sql`coalesce(${s.branch}::text, 'head')` : split === 'category' ? sql`e.category_id::text` : sql`'all'`
  const rows = (await tx.execute<{ k: string; d: string; v: string }>(sql`
    select ${key} as k, (${s.day})::text as d, ${s.value} as v from ${s.from}
    where ${s.day} between ${from}::date and ${to}::date and ${inScope} ${s.where ? sql`and ${s.where}` : sql``} group by 1, 2`)).rows
  const out = new Map<string, Map<string, number>>()
  for (const r of rows) { if (!out.has(r.k)) out.set(r.k, new Map()); out.get(r.k)!.set(r.d, Number(r.v)) }
  return out
}

/** The days (or months) of a period, in order. */
function buckets(from: string, to: string, by: 'day' | 'month') {
  const out: string[] = []
  const cur = new Date(`${from}T00:00:00Z`), end = new Date(`${to}T00:00:00Z`)
  if (by === 'month') cur.setUTCDate(1)
  while (cur <= end && out.length < 1200) {
    out.push(by === 'day' ? cur.toISOString().slice(0, 10) : cur.toISOString().slice(0, 7))
    if (by === 'day') cur.setUTCDate(cur.getUTCDate() + 1); else cur.setUTCMonth(cur.getUTCMonth() + 1)
  }
  return out
}
const roll = (days: Map<string, number> | undefined, keys: string[], by: 'day' | 'month') => {
  const sum = new Map<string, number>()
  for (const [d, v] of days ?? []) { const k = by === 'day' ? d : d.slice(0, 7); sum.set(k, (sum.get(k) ?? 0) + v) }
  return keys.map((k) => sum.get(k) ?? 0)
}
const running = (v: number[]) => { let t = 0; return v.map((x) => (t += x)) }
const fmtDay = (k: string) => new Date(`${k}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const fmtMonth = (k: string) => new Date(`${k}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'short', year: '2-digit', timeZone: 'UTC' })

/** Works out one chart. Head office's branch list comes in so branches can be named. */
export async function compareData(tx: Tx, actor: Actor, raw: unknown, branchNames: { id: string; name: string }[]): Promise<CompareData> {
  const spec = cleanSpec(raw)
  if (!mayUse(actor, spec.metric)) throw new Error('You cannot see this measure')
  const today = todayIST()
  const money = METRICS[spec.metric].money
  const isSuper = actor.role === 'super_admin'
  // a branch works only on its own (RLS too); head office on whatever it picked
  const scope = isSuper ? spec.branches : []
  const nameOf = (id: string) => (id === 'head' ? 'Head office (own)' : branchNames.find((b) => b.id === id)?.name ?? 'Branch')
  const finish = (series: CompareSeries[]) => spec.cumulative ? series.map((s) => ({ ...s, values: running(s.values) })) : series

  if (spec.mode === 'periods') {
    const periods = spec.periods.map((p) => resolvePeriod(p, today))
    const lists = periods.map((p) => buckets(p.from, p.to, spec.by))
    const len = Math.max(...lists.map((l) => l.length))
    if (len > 800) throw new Error('That period is too long to show day by day: pick “month by month”')
    const series: CompareSeries[] = []
    for (const [i, p] of periods.entries()) {
      const days = (await daily(tx, spec.metric, p.from, p.to, scope, 'none')).get('all')
      const values = roll(days, lists[i], spec.by)
      series.push({ name: p.label, values, total: values.reduce((a, b) => a + b, 0), at: lists[i].map((k) => (spec.by === 'day' ? fmtDay(k) : fmtMonth(k))) })
    }
    // the same points line up: day 1 with day 1, the 1st month with the 1st month
    const labels = Array.from({ length: len }, (_, i) => (spec.by === 'day' ? `Day ${i + 1}` : `Month ${i + 1}`))
    const sameMonths = periods.every((p) => p.from.slice(8) === '01') && spec.by === 'day'
    return { labels: sameMonths ? labels.map((_, i) => String(i + 1)) : labels, series: finish(series), money, note: scope.length ? nameOf(scope[0]) : null }
  }

  const r = resolvePeriod(spec.range, today)
  const keys = buckets(r.from, r.to, spec.by)
  if (keys.length > 800) throw new Error('That period is too long to show day by day: pick “month by month”')
  const labels = keys.map((k) => (spec.by === 'day' ? fmtDay(k) : fmtMonth(k)))
  const split = spec.mode === 'branches' ? 'branch' : 'category'
  const data = await daily(tx, spec.metric, r.from, r.to, spec.mode === 'branches' ? scope : scope, split)
  let names: { key: string; name: string }[]
  if (spec.mode === 'branches') {
    names = scope.length ? scope.map((id) => ({ key: id, name: nameOf(id) }))
      : isSuper ? [...branchNames.map((b) => ({ key: b.id, name: b.name })), ...(data.has('head') ? [{ key: 'head', name: nameOf('head') }] : [])]
      : [...data.keys()].map((k) => ({ key: k, name: k === actor.branchId ? 'My branch' : nameOf(k) }))
  } else {
    const cats = (await tx.execute<{ id: string; name: string }>(sql`select id::text, name from expense_categories order by sort_order, lower(name)`)).rows
    names = cats.filter((c) => data.has(c.id)).map((c) => ({ key: c.id, name: c.name }))
  }
  const series = names.map((n) => { const values = roll(data.get(n.key), keys, spec.by); return { name: n.name, values, total: values.reduce((a, b) => a + b, 0), at: labels } })
    .sort((a, b) => b.total - a.total).slice(0, MAX_SERIES)
  return { labels, series: finish(series), money, note: r.label + (spec.mode === 'categories' && scope.length ? ` · ${nameOf(scope[0])}` : '') }
}

// ---- each person's saved charts -----------------------------------------------------------------------------------
export const MAX_CHARTS = 30
export type SavedChart = { id: string; spec: CompareSpec }

export async function listCharts(tx: Tx, actor: Actor): Promise<SavedChart[]> {
  const rows = await tx.select({ id: userCompareCharts.id, spec: userCompareCharts.spec }).from(userCompareCharts)
    .where(eq(userCompareCharts.userId, actor.userId)).orderBy(asc(userCompareCharts.sortOrder), asc(userCompareCharts.createdAt))
  return rows.flatMap((r) => { try { return [{ id: r.id, spec: cleanSpec(r.spec) }] } catch { return [] } })
}

export async function saveChart(tx: Tx, actor: Actor, id: string | null, raw: unknown) {
  if (actor.role === 'student') throw new Error('Forbidden')
  const spec = cleanSpec(raw)
  if (!mayUse(actor, spec.metric)) throw new Error('You cannot see this measure')
  if (id) {
    const [c] = await tx.update(userCompareCharts).set({ spec }).where(and(eq(userCompareCharts.id, z.string().uuid().parse(id)), eq(userCompareCharts.userId, actor.userId))).returning({ id: userCompareCharts.id })
    if (!c) throw new Error('Chart not found')
    return c
  }
  const [{ n, top }] = (await tx.execute<{ n: number; top: number }>(sql`select count(*)::int as n, coalesce(max(sort_order), 0)::int as top from user_compare_charts where user_id = ${actor.userId}`)).rows
  if (Number(n) >= MAX_CHARTS) throw new Error(`At most ${MAX_CHARTS} charts: remove one first`)
  const [c] = await tx.insert(userCompareCharts).values({ userId: actor.userId, spec, sortOrder: Number(top) + 1 }).returning({ id: userCompareCharts.id })
  return c
}

export async function deleteChart(tx: Tx, actor: Actor, id: string) {
  await tx.delete(userCompareCharts).where(and(eq(userCompareCharts.id, z.string().uuid().parse(id)), eq(userCompareCharts.userId, actor.userId)))
}

/** Puts the charts in this order (ids of this person's charts). */
export async function orderCharts(tx: Tx, actor: Actor, ids: string[]) {
  for (const [i, id] of z.array(z.string().uuid()).max(MAX_CHARTS).parse(ids).entries())
    await tx.update(userCompareCharts).set({ sortOrder: i }).where(and(eq(userCompareCharts.id, id), eq(userCompareCharts.userId, actor.userId)))
}
