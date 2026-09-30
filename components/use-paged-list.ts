'use client'
import { useEffect, useRef, useState } from 'react'
import type { ActionResult } from '@/app/actions'

export const PAGE_SIZE = 25

/**
 * A list that searches and pages on the SERVER, so it works the same with 30 rows or 30,000.
 * `initial` is the first page rendered by the server; when the server sends fresh data (after a save)
 * the current query is simply re-run.
 */
export function usePagedList<T>(initial: { rows: T[]; total: number }, fetcher: (q: string, page: number) => Promise<ActionResult<{ rows: T[]; total: number }>>) {
  const [q, setQ] = useState('')
  const [page, setPage] = useState(0)
  const [data, setData] = useState(initial)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const seq = useRef(0)

  const run = (query: string, p: number, delay: number) => {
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

  // typing / paging -> fetch (debounced for typing)
  const first = useRef(true)
  useEffect(() => {
    if (first.current) { first.current = false; return }
    if (q === '' && page === 0) { seq.current++; setLoading(false); setData(initial); return }
    return run(q, page, q ? 250 : 0)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, page])

  // Fresh server data after a save: watch the server-sent rows array itself (a new {rows,total} object is built on every render).
  const lastRows = useRef(initial.rows)
  useEffect(() => {
    if (lastRows.current === initial.rows) return
    lastRows.current = initial.rows
    if (q === '' && page === 0) setData({ rows: initial.rows, total: initial.total })
    else return run(q, page, 0)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial.rows])

  const pages = Math.max(1, Math.ceil(data.total / PAGE_SIZE))
  return { rows: data.rows, total: data.total, q, setQ: (v: string) => { setPage(0); setQ(v) }, page, setPage, pages, loading, error }
}
