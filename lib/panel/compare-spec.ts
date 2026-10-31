// Compare: a comparison chart a person builds for themselves (saved per person, user_compare_charts). Shared by the
// server (validating and working it out) and the browser (the builder). Periods are kept as words ("this month",
// "same month last year") where possible, so a saved chart stays current; a fixed range is kept as dates.
import { todayIST } from '@/lib/ist'

export const METRICS = {
  collected: { label: 'Fees collected', money: true },
  expenses: { label: 'Expenses', money: true },
  net: { label: 'Net profit (collected − expenses)', money: true },
  fees_agreed: { label: 'Business (fees of new admissions)', money: true },
  registrations: { label: 'Registrations', money: false },
  leads: { label: 'New leads', money: false },
  visits: { label: 'Visits', money: false },
  calls: { label: 'Calls', money: false },
} as const
export type Metric = keyof typeof METRICS

/** Periods in words: they move with the calendar. `month_back_N` = the month N months before this one. */
export const RELATIVE = {
  this_month: 'This month', last_month: 'Last month', month_back_2: '2 months ago', month_back_3: '3 months ago',
  same_month_last_year: 'Same month last year', last_month_last_year: 'Last month, a year before',
  this_week: 'This week', last_week: 'Last week', last_30_days: 'Last 30 days', last_3_months: 'Last 3 months',
  last_6_months: 'Last 6 months', last_12_months: 'Last 12 months', this_year: 'This year (Apr–Mar)', last_year: 'Last year (Apr–Mar)',
} as const
export type Relative = keyof typeof RELATIVE
export type Period = { rel: Relative } | { from: string; to: string }

export type CompareMode = 'periods' | 'branches' | 'categories'
export type CompareSpec = {
  title: string
  metric: Metric
  /** periods: one line per period (this month against last month…); branches: one line per branch; categories: one per expense category */
  mode: CompareMode
  chart: 'line' | 'bar'
  by: 'day' | 'month'
  /** a running total instead of each day / month on its own */
  cumulative: boolean
  /** periods mode: the periods compared (2 to 8) */
  periods: Period[]
  /** branches and categories mode: the period shown */
  range: Period
  /** branches mode: the branches compared ([] = every branch). Other modes: [] = every branch together, or one branch ('head' = head office's own expenses) */
  branches: string[]
}

export const COLORS = ['#4a4af4', '#10b981', '#f59e0b', '#ef4444', '#06b6d4', '#8b5cf6', '#ec4899', '#84cc16', '#64748b', '#0ea5e9', '#d946ef', '#14b8a6']
export const MAX_SERIES = 12
const ISO = /^\d{4}-\d{2}-\d{2}$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const ymd = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10)
const monthLabel = (from: string) => new Date(`${from}T00:00:00Z`).toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' })
const dayLabel = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'UTC' })

/** A period as dates (India days) with a short name. Periods never run past today. */
export function resolvePeriod(p: Period, today = todayIST()): { from: string; to: string; label: string } {
  const [y, m, d] = today.split('-').map(Number)
  const clip = (r: { from: string; to: string; label: string }) => ({ ...r, to: r.to > today ? today : r.to })
  const month = (back: number) => { const from = ymd(y, m - 1 - back, 1); return clip({ from, to: ymd(y, m - back, 0), label: monthLabel(from) }) }
  const fy = y - (m >= 4 ? 0 : 1)
  if ('rel' in p) {
    switch (p.rel) {
      case 'this_month': return month(0)
      case 'last_month': return month(1)
      case 'month_back_2': return month(2)
      case 'month_back_3': return month(3)
      case 'same_month_last_year': return month(12)
      case 'last_month_last_year': return month(13)
      case 'this_week': { const dow = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7; const from = ymd(y, m - 1, d - dow); return { from, to: today, label: `Week of ${dayLabel(from)}` } }
      case 'last_week': { const dow = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7; const from = ymd(y, m - 1, d - dow - 7); return { from, to: ymd(y, m - 1, d - dow - 1), label: `Week of ${dayLabel(from)}` } }
      case 'last_30_days': return { from: ymd(y, m - 1, d - 29), to: today, label: 'Last 30 days' }
      case 'last_3_months': return { from: ymd(y, m - 3, 1), to: today, label: 'Last 3 months' }
      case 'last_6_months': return { from: ymd(y, m - 6, 1), to: today, label: 'Last 6 months' }
      case 'last_12_months': return { from: ymd(y, m - 12, 1), to: today, label: 'Last 12 months' }
      case 'this_year': return { from: ymd(fy, 3, 1), to: today, label: `FY ${fy}-${String(fy + 1).slice(2)}` }
      case 'last_year': return { from: ymd(fy - 1, 3, 1), to: ymd(fy, 2, 31), label: `FY ${fy - 1}-${String(fy).slice(2)}` }
    }
  }
  const r = p as { from: string; to: string }
  const whole = r.from.slice(8) === '01' && r.from.slice(0, 7) === r.to.slice(0, 7) && ymd(Number(r.to.slice(0, 4)), Number(r.to.slice(5, 7)), 0) === r.to
  return clip({ from: r.from, to: r.to, label: whole ? monthLabel(r.from) : `${dayLabel(r.from)} – ${dayLabel(r.to)}` })
}

const cleanPeriod = (p: unknown): Period => {
  const x = p as Record<string, unknown>
  if (x && typeof x.rel === 'string' && x.rel in RELATIVE) return { rel: x.rel as Relative }
  if (x && typeof x.from === 'string' && typeof x.to === 'string' && ISO.test(x.from) && ISO.test(x.to) && x.from <= x.to && x.from >= '2000-01-01') return { from: x.from, to: x.to }
  throw new Error('Choose a valid period')
}

/** A chart as saved: only what is known, within limits; throws on anything else. */
export function cleanSpec(raw: unknown): CompareSpec {
  const r = raw as Partial<CompareSpec>
  if (!r || typeof r !== 'object') throw new Error('Invalid chart')
  const metric = (typeof r.metric === 'string' && r.metric in METRICS ? r.metric : null) as Metric | null
  if (!metric) throw new Error('Choose what to compare')
  const mode: CompareMode = r.mode === 'branches' || r.mode === 'categories' ? r.mode : 'periods'
  if (mode === 'categories' && metric !== 'expenses') throw new Error('Categories can only be compared for expenses')
  const periods = mode === 'periods' ? (Array.isArray(r.periods) ? r.periods : []).map(cleanPeriod) : []
  if (mode === 'periods' && (periods.length < 2 || periods.length > 8)) throw new Error('Compare 2 to 8 periods')
  const branches = [...new Set((Array.isArray(r.branches) ? r.branches : []).map(String).filter((b) => UUID.test(b) || b === 'head'))].slice(0, MAX_SERIES)
  if (mode !== 'branches' && branches.length > 1) throw new Error('Pick one branch, or every branch together')
  return {
    title: String(r.title ?? '').replace(/\s+/g, ' ').trim().slice(0, 80) || METRICS[metric].label,
    metric, mode, chart: r.chart === 'bar' ? 'bar' : 'line', by: r.by === 'month' ? 'month' : 'day', cumulative: !!r.cumulative,
    periods, range: mode === 'periods' ? { rel: 'this_month' } : cleanPeriod(r.range ?? { rel: 'last_6_months' }), branches,
  }
}

/** Ready-made charts to start from (the builder fills in the rest). */
export const STARTERS: { label: string; spec: CompareSpec; needs: 'money' | 'expense' | 'report' | 'super' }[] = [
  { label: 'This month vs last month — collection', needs: 'money', spec: { title: 'Collection: this month vs last month', metric: 'collected', mode: 'periods', chart: 'line', by: 'day', cumulative: true, periods: [{ rel: 'this_month' }, { rel: 'last_month' }, { rel: 'same_month_last_year' }], range: { rel: 'this_month' }, branches: [] } },
  { label: 'This year vs last year, month by month — net profit', needs: 'expense', spec: { title: 'Net profit: this year vs last year', metric: 'net', mode: 'periods', chart: 'bar', by: 'month', cumulative: false, periods: [{ rel: 'this_year' }, { rel: 'last_year' }], range: { rel: 'this_month' }, branches: [] } },
  { label: 'Branches side by side — collection, last 6 months', needs: 'super', spec: { title: 'Collection by branch', metric: 'collected', mode: 'branches', chart: 'line', by: 'month', cumulative: false, periods: [], range: { rel: 'last_6_months' }, branches: [] } },
  { label: 'Expenses by category — last 6 months', needs: 'expense', spec: { title: 'Expenses by category', metric: 'expenses', mode: 'categories', chart: 'bar', by: 'month', cumulative: false, periods: [], range: { rel: 'last_6_months' }, branches: [] } },
  { label: 'Registrations: this month vs last month', needs: 'report', spec: { title: 'Registrations: this month vs last month', metric: 'registrations', mode: 'periods', chart: 'line', by: 'day', cumulative: true, periods: [{ rel: 'this_month' }, { rel: 'last_month' }], range: { rel: 'this_month' }, branches: [] } },
]
