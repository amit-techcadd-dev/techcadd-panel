'use client'
// Ticking rows of a table for a bulk action. Only rows on the page shown can be ticked: the selection is emptied when
// the page, the search, the filters or the sort change (`resetKey`), and rows that left the page after a refresh drop out.
import { useEffect, useMemo, useRef, useState } from 'react'

/** The most rows one bulk action takes (the server checks the same). */
export const BULK_MAX = 200

export function useSelection<T>(rows: readonly T[], idOf: (r: T) => string, resetKey: unknown = null, selectable: (r: T) => boolean = () => true) {
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const key = JSON.stringify(resetKey ?? null)
  const lastKey = useRef(key)
  useEffect(() => {
    if (lastKey.current === key) return
    lastKey.current = key
    setPicked(new Set())
  }, [key])

  const pickable = useMemo(() => rows.filter(selectable).map(idOf), [rows]) // eslint-disable-line react-hooks/exhaustive-deps
  // what is still on the page (a row deleted or moved by a bulk action is gone after the refresh)
  const ids = useMemo(() => pickable.filter((id) => picked.has(id)), [pickable, picked])
  const all = pickable.length > 0 && ids.length === pickable.length

  return {
    /** The ticked ids, in the page's order. */
    ids,
    count: ids.length,
    /** The ticked rows themselves. */
    rows: rows.filter((r) => picked.has(idOf(r))),
    isOn: (id: string) => picked.has(id),
    canPick: (r: T) => selectable(r),
    toggle: (id: string) => setPicked((cur) => { const n = new Set(cur); if (n.has(id)) n.delete(id); else n.add(id); return n }),
    /** The header box: everything on this page, or nothing. */
    all,
    some: ids.length > 0 && !all,
    toggleAll: () => setPicked(all ? new Set() : new Set(pickable.slice(0, BULK_MAX))),
    clear: () => setPicked(new Set()),
  }
}

export type Selection = ReturnType<typeof useSelection<unknown>>

/** What a bulk action did, row by row (app/bulk-actions.ts). */
export type BulkOutcome = { done: number; skipped: { id: string; reason: string }[] }

/** "3 done, 2 skipped: RG-12 (already discontinued); RG-14 (…)". `label` names a row by its id (its number or name). */
export function bulkMessage(r: BulkOutcome, verb: string, label: (id: string) => string = () => '') {
  const head = `${r.done} ${verb}`
  if (!r.skipped.length) return head
  // the same reason for every row is said once
  const reasons = [...new Set(r.skipped.map((s) => s.reason))]
  const list = reasons.length === 1
    ? `${reasons[0]}`
    : r.skipped.slice(0, 5).map((s) => `${label(s.id) || 'one'} (${s.reason})`).join('; ') + (r.skipped.length > 5 ? `; and ${r.skipped.length - 5} more` : '')
  return `${head}, ${r.skipped.length} skipped: ${list}`
}
