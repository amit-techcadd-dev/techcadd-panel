'use client'
// One toolbar for every list screen: search, screen-specific filters, a date range (presets or custom) and sort.
import { useEffect, useState } from 'react'
import { ExportButton } from '@/components/export-button'
import { UploadButton, UPLOADS_FOR_LIST } from '@/components/upload-button'
import { ArrowDown, ArrowUp, ArrowUpDown, CalendarDays, EyeOff, Search, SlidersHorizontal, X } from 'lucide-react'
import type { ListQuery } from '@/lib/list-query'
import { DateInput } from '@/components/date-input'

export type FilterDef = { key: string; label: string; options: { value: string; label: string }[] }
export type SortDef = { key: string; label: string; dir: 'asc' | 'desc' }

/** The part of usePagedList the toolbar and headers need (the users screen supplies its own, client-side). */
export type ListControls = {
  query: ListQuery
  q: string
  setQ: (v: string) => void
  filter: (k: string) => string
  setFilter: (k: string, v: string) => void
  setRange: (from: string, to: string) => void
  setSort: (sort: string, dir: 'asc' | 'desc') => void
  toggleSort: (key: string, firstDir?: 'asc' | 'desc') => void
  reset: () => void
  filtered: boolean
}

const day = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const shift = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return day(d) }

/** Presets are worked out in the viewer's own time zone. */
function preset(key: string): [string, string] {
  const now = new Date()
  switch (key) {
    case 'today': return [day(now), day(now)]
    case 'yesterday': return [shift(-1), shift(-1)]
    case '7d': return [shift(-6), day(now)]
    case '30d': return [shift(-29), day(now)]
    case 'month': return [day(new Date(now.getFullYear(), now.getMonth(), 1)), day(now)]
    case 'last_month': return [day(new Date(now.getFullYear(), now.getMonth() - 1, 1)), day(new Date(now.getFullYear(), now.getMonth(), 0))]
    case 'next7': return [day(now), shift(6)]
    case 'year': return [`${now.getFullYear()}-01-01`, day(now)]
    case 'last_year': return [`${now.getFullYear() - 1}-01-01`, `${now.getFullYear() - 1}-12-31`]
    default: return ['', '']
  }
}

const PAST = [['today', 'Today'], ['yesterday', 'Yesterday'], ['7d', 'Last 7 days'], ['30d', 'Last 30 days'], ['month', 'This month'], ['last_month', 'Last month'], ['year', 'This year'], ['last_year', 'Last year']]
const FUTURE = [['today', 'Today'], ['next7', 'Next 7 days'], ['7d', 'Last 7 days'], ['month', 'This month'], ['last_month', 'Last month'], ['year', 'This year']]

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
/** The whole of one calendar month: [first day, last day]. m is 0-11. */
const monthRange = (y: number, m: number): [string, string] => [day(new Date(y, m, 1)), day(new Date(y, m + 1, 0))]
/** The month a range covers exactly (1st to its last day), else null. */
function wholeMonth(from: string, to: string): { y: number; m: number } | null {
  const f = /^(\d{4})-(\d{2})-01$/.exec(from)
  if (!f) return null
  const y = Number(f[1]), m = Number(f[2]) - 1
  return monthRange(y, m)[1] === to ? { y, m } : null
}

const HIDE_KEY = 'list-filters-hidden'
/** Hide / show the filters: one choice for every list, kept in this browser. */
function useFiltersHidden(): [boolean, (v: boolean) => void] {
  const [hidden, setHidden] = useState(false)
  useEffect(() => { try { setHidden(localStorage.getItem(HIDE_KEY) === '1') } catch { /* private mode */ } }, [])
  return [hidden, (v: boolean) => { setHidden(v); try { localStorage.setItem(HIDE_KEY, v ? '1' : '0') } catch { /* private mode */ } }]
}

export function ListToolbar({ list, placeholder, autoFocus, filters = [], dateLabel, dateFuture, sorts = [], exportList }: {
  list: ListControls; placeholder: string; autoFocus?: boolean; filters?: FilterDef[]
  /** the list's key in modules/exports/lists.ts: shows Export (Excel / CSV / PDF of what the list shows, all pages) */
  exportList?: string
  /** e.g. "Call date"; omit to hide the date filter. */
  dateLabel?: string
  /** Offer "Next 7 days" (for due / follow-up dates). */
  dateFuture?: boolean
  sorts?: SortDef[]
}) {
  const { from = '', to = '' } = list.query
  const presets = dateFuture ? FUTURE : PAST
  const current = presets.find(([k]) => { const [a, b] = preset(k); return a === from && b === to })?.[0]
  const [custom, setCustom] = useState(false)
  const [pickMonth, setPickMonth] = useState(false)
  const month = wholeMonth(from, to)
  const rangeValue = !from && !to ? '' : current && !custom && !pickMonth ? current : month && !custom ? 'pick_month' : 'custom'
  const sortValue = list.query.sort ? `${list.query.sort}:${list.query.dir ?? 'desc'}` : ''
  const [hidden, setHidden] = useFiltersHidden()
  const thisYear = new Date().getFullYear()
  const years = Array.from({ length: thisYear + (dateFuture ? 1 : 0) - 2018 + 1 }, (_, i) => thisYear + (dateFuture ? 1 : 0) - i)
  // how many filters are on (shown on the button while they are hidden)
  const setCount = filters.filter((fd) => list.filter(fd.key)).length + (from || to ? 1 : 0) + (sortValue ? 1 : 0)

  return (
    <div className="table-toolbar list-toolbar">
      <div className="table-search">
        <Search size={16} />
        <input value={list.q} onChange={(e) => list.setQ(e.target.value)} placeholder={placeholder} autoFocus={autoFocus} aria-label="Search" />
        {list.q && <button type="button" className="search-clear" onClick={() => list.setQ('')} aria-label="Clear search"><X size={14} /></button>}
      </div>
      <div className="toolbar-controls">
        {hidden ? (
          <button type="button" className={`filter-button${setCount ? ' is-set' : ''}`} onClick={() => setHidden(false)} title="Show the filters again"><SlidersHorizontal size={13} /> Show filters{setCount ? ` (${setCount} on)` : ''}</button>
        ) : <>
        {filters.map((fd) => (
          <select key={fd.key} className={`toolbar-select${list.filter(fd.key) ? ' is-set' : ''}`} value={list.filter(fd.key)} onChange={(e) => list.setFilter(fd.key, e.target.value)} aria-label={fd.label}>
            <option value="">{fd.label}: all</option>
            {fd.options.map((o) => <option key={o.value} value={o.value}>{fd.label}: {o.label}</option>)}
          </select>
        ))}
        {dateLabel && (
          <>
            <label className={`toolbar-select toolbar-date${from || to ? ' is-set' : ''}`}>
              <CalendarDays size={14} />
              <select value={rangeValue} aria-label={dateLabel} onChange={(e) => {
                const v = e.target.value
                setCustom(v === 'custom')
                setPickMonth(v === 'pick_month')
                if (v === 'custom') list.setRange(from || shift(-29), to || day(new Date()))
                else if (v === 'pick_month') { const n = new Date(); const [a, b] = month ? monthRange(month.y, month.m) : monthRange(n.getFullYear(), n.getMonth()); list.setRange(a, b) }
                else { const [a, b] = preset(v); list.setRange(a, b) }
              }}>
                <option value="">{dateLabel}: any time</option>
                {presets.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                <option value="pick_month">Pick month &amp; year…</option>
                <option value="custom">Custom range…</option>
              </select>
            </label>
            {rangeValue === 'pick_month' && month && (
              <span className="toolbar-range">
                <select className="toolbar-select is-set" value={month.m} aria-label={`${dateLabel} month`} onChange={(e) => { const [a, b] = monthRange(month.y, Number(e.target.value)); list.setRange(a, b) }}>
                  {MONTHS.map((n, i) => <option key={n} value={i}>{n}</option>)}
                </select>
                <select className="toolbar-select is-set" value={month.y} aria-label={`${dateLabel} year`} onChange={(e) => { const [a, b] = monthRange(Number(e.target.value), month.m); list.setRange(a, b) }}>
                  {!years.includes(month.y) && <option value={month.y}>{month.y}</option>}
                  {years.map((y) => <option key={y} value={y}>{y}</option>)}
                </select>
              </span>
            )}
            {rangeValue === 'custom' && (
              <span className="toolbar-range">
                <DateInput type="date" value={from} max={to || undefined} onChange={(e) => list.setRange(e.target.value, to)} aria-label={`${dateLabel} from`} />
                <span>to</span>
                <DateInput type="date" value={to} min={from || undefined} onChange={(e) => list.setRange(from, e.target.value)} aria-label={`${dateLabel} to`} />
              </span>
            )}
          </>
        )}
        {sorts.length > 0 && (
          <label className={`toolbar-select toolbar-date${sortValue ? ' is-set' : ''}`}>
            <ArrowUpDown size={14} />
            <select value={sortValue} aria-label="Sort" onChange={(e) => { const [k, d] = e.target.value.split(':'); if (k) list.setSort(k, d as 'asc' | 'desc'); else list.setSort('', 'desc') }}>
              <option value="">Sort: default</option>
              {sorts.map((s) => <option key={`${s.key}:${s.dir}`} value={`${s.key}:${s.dir}`}>{s.label}</option>)}
            </select>
          </label>
        )}
        {(list.filtered || sortValue) && <button type="button" className="filter-button" onClick={() => { setCustom(false); setPickMonth(false); list.reset() }}><X size={13} /> Clear</button>}
        <button type="button" className="filter-button" onClick={() => setHidden(true)} title="Hide the filters (they keep working; Show filters brings them back)"><EyeOff size={13} /> Hide</button>
        </>}
        {exportList && UPLOADS_FOR_LIST[exportList] && <UploadButton kinds={UPLOADS_FOR_LIST[exportList]} />}
        {exportList && <ExportButton list={exportList} query={list.query} />}
      </div>
    </div>
  )
}

/** A clickable column header that sorts the list by `k`. */
export function SortTh({ list, k, first = 'asc', children }: { list: ListControls; k: string; first?: 'asc' | 'desc'; children: React.ReactNode }) {
  const on = list.query.sort === k
  const Icon = !on ? ArrowUpDown : list.query.dir === 'asc' ? ArrowUp : ArrowDown
  return (
    <th aria-sort={on ? (list.query.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
      <button type="button" className={`th-sort${on ? ' on' : ''}`} onClick={() => list.toggleSort(k, first)}>{children}<Icon size={12} /></button>
    </th>
  )
}

/** Turns catalog rows into select options. */
export const opts = <T,>(rows: T[], value: (r: T) => string, label: (r: T) => string) => rows.map((r) => ({ value: value(r), label: label(r) }))

/** Follow-up filter shared by calls and enquiries. */
export const FOLLOW = [{ value: 'overdue', label: 'Overdue' }, { value: 'today', label: 'Due today' }, { value: 'upcoming', label: 'Upcoming' }, { value: 'none', label: 'No follow-up' }]
