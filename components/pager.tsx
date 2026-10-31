'use client'
// Under every paged list: what is shown, Rows per page (25 / 50 / 75 / 100, remembered for every list) and the pages.
import { PAGE_SIZES } from '@/lib/list-query'

export function Pager({ page, pages, total, shown, loading, setPage, noun, size = 25, setSize }: {
  page: number; pages: number; total: number; shown: number; loading: boolean; setPage: (p: number) => void; noun: string
  /** rows per page, and changing it (the Rows choice hides without it) */
  size?: number; setSize?: (n: number) => void
}) {
  const from = total === 0 ? 0 : page * size + 1
  return (
    <div className="pagination">
      <span>{loading ? 'Loading…' : <>Showing <strong>{from}–{from + shown - (shown ? 1 : 0)}</strong> of <strong>{total.toLocaleString('en-IN')}</strong> {noun}</>}</span>
      <div className="pager-right">
        {setSize && (
          <label className="pager-size">Rows
            <select value={size} disabled={loading} onChange={(e) => setSize(Number(e.target.value))} aria-label="Rows per page">
              {PAGE_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
        )}
        <button className="page-btn" disabled={page === 0 || loading} onClick={() => setPage(0)} aria-label="First page" title="First page">«</button>
        <button className="page-btn" disabled={page === 0 || loading} onClick={() => setPage(page - 1)} aria-label="Previous page">‹</button>
        <span style={{ margin: '0 8px', fontSize: 11 }}>Page {page + 1} of {pages.toLocaleString('en-IN')}</span>
        <button className="page-btn" disabled={page + 1 >= pages || loading} onClick={() => setPage(page + 1)} aria-label="Next page">›</button>
        <button className="page-btn" disabled={page + 1 >= pages || loading} onClick={() => setPage(pages - 1)} aria-label="Last page" title="Last page">»</button>
      </div>
    </div>
  )
}
