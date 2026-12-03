'use client'
import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import type { ActionResult } from '@/app/actions'
import { useNavPending } from '@/components/nav-progress'
import { isEmptyQuery, pageSize, ROWS_COOKIE, type ListQuery } from '@/lib/list-query'

export const PAGE_SIZE = 25
const SIZE_KEY = 'list-page-size'
/** The rows-per-page this person picked last (kept in the browser; every list starts with it). */
export function storedSize() { try { return pageSize({ size: Number(localStorage.getItem(SIZE_KEY)) }) } catch { return 25 } }
export function storeSize(n: number) {
  try { localStorage.setItem(SIZE_KEY, String(n)) } catch { /* private mode */ }
  document.cookie = `${ROWS_COOKIE}=${n}; path=/; max-age=31536000; samesite=lax`
}

/**
 * A list that searches, filters, sorts and pages on the SERVER, so it works the same with 30 rows or 30,000.
 * `initial` is the first page rendered by the server (no filters); when the server sends fresh data (after a save)
 * the current query is simply re-run.
 * A fetcher may also send `summary`: the page's headline cards recounted for the same search and filters
 * (read it as `list.summary`, only set while a filter is on; the server's own summary is the original).
 */
export function usePagedList<T, S = unknown>(initial: { rows: T[]; total: number }, fetcher: (lq: ListQuery, page: number) => Promise<ActionResult<{ rows: T[]; total: number; summary?: S }>>) {
  // ?q=... in the address (the top bar's search opens a list this way) starts the list already searched.
  // ?f.<filter>=<value> starts it already filtered (a dashboard line opens "students without a batch" this way)
  const sp = useSearchParams()
  const urlQ = sp.get('q') ?? ''
  const urlF = Object.fromEntries([...sp.entries()].filter(([k, v]) => k.startsWith('f.') && v).map(([k, v]) => [k.slice(2), v]))
  const [lq, setLq] = useState<ListQuery>(() => ({ ...(urlQ ? { q: urlQ } : {}), ...(Object.keys(urlF).length ? { f: urlF } : {}) }))
  const [page, setPage] = useState(0)
  const [data, setData] = useState<{ rows: T[]; total: number; summary?: S }>(initial)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const seq = useRef(0)
  const typed = useRef(false) // only typing in the search box is debounced; picking a filter fetches at once
  useNavPending(loading)

  const run = (query: ListQuery, p: number, delay: number) => {
    const my = ++seq.current
    setLoading(true)
    const t = setTimeout(async () => {
      const r = await fetcher(query, p)
      if (my !== seq.current) return // a newer request superseded this one
      setLoading(false)
      if (r.ok && r.data) { setData(r.data); setError('') } else if (!r.ok) setError(r.error)
    }, delay)
    return () => clearTimeout(t)
  }

  // the server's first page is 25 rows: a person who picked another size gets theirs once the page is up
  useEffect(() => { const s = storedSize(); if (s !== 25) setLq((cur) => ({ ...cur, size: s })) }, [])
  /** Nothing searched, filtered, sorted or resized: what the server sent first. */
  const plain = (q: ListQuery) => isEmptyQuery(q) && pageSize(q) === 25

  const first = useRef(true)
  useEffect(() => {
    if (first.current) { first.current = false; if (plain(lq)) return }
    const delay = typed.current ? 250 : 0
    typed.current = false
    if (plain(lq) && page === 0) { seq.current++; setLoading(false); setData(initial); return }
    return run(lq, page, delay)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lq, page])

  // Fresh server data after a save: watch the server-sent rows array itself (a new {rows,total} object is built on every render).
  const lastRows = useRef(initial.rows)
  useEffect(() => {
    if (lastRows.current === initial.rows) return
    lastRows.current = initial.rows
    if (plain(lq) && page === 0) setData({ rows: initial.rows, total: initial.total })
    else return run(lq, page, 0)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial.rows])

  const update = (patch: Partial<ListQuery>) => { setPage(0); setLq((cur) => ({ ...cur, ...patch })) }

  // A new search from the top bar while this list is already open.
  const lastUrlQ = useRef(urlQ)
  useEffect(() => {
    if (lastUrlQ.current === urlQ) return
    lastUrlQ.current = urlQ
    update({ q: urlQ })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlQ])
  const size = pageSize(lq)
  const pages = Math.max(1, Math.ceil(data.total / size))
  const filtered = !isEmptyQuery({ ...lq, sort: undefined, size: undefined })
  return {
    /** The cards recounted for the current search and filters (from the fetcher); undefined with no filter on. */
    summary: filtered ? data.summary : undefined,
    rows: data.rows, total: data.total, page, setPage, pages, loading, error, size,
    /** Rows per page (25, 50, 75, 100): back to the first page, and remembered for every list. */
    setSize: (n: number) => { storeSize(n); update({ size: n }) },
    query: lq,
    q: lq.q ?? '',
    setQ: (v: string) => { typed.current = true; update({ q: v }) },
    filter: (k: string) => lq.f?.[k] ?? '',
    setFilter: (k: string, v: string) => update({ f: { ...lq.f, [k]: v } }),
    /** Several filters at once (one fetch). */
    setFilters: (p: Record<string, string>) => update({ f: { ...lq.f, ...p } }),
    setRange: (from: string, to: string) => update({ from: from || undefined, to: to || undefined }),
    setSort: (sort: string, dir: 'asc' | 'desc') => update({ sort, dir }),
    /** Header click: first click sorts this column (descending for dates/amounts, else ascending), next click flips. */
    toggleSort: (key: string, firstDir: 'asc' | 'desc' = 'asc') =>
      update(lq.sort === key ? { dir: lq.dir === 'asc' ? 'desc' : 'asc' } : { sort: key, dir: firstDir }),
    reset: () => update({ q: '', from: undefined, to: undefined, sort: undefined, dir: undefined, f: {} }), // the page size stays
    filtered,
  }
}

export type PagedList = ReturnType<typeof usePagedList<unknown>>
