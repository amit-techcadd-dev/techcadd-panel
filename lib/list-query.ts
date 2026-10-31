// Shared (client + server) shape of a list screen's search / filter / date range / sort. No server-only imports here.
export type ListQuery = {
  q?: string
  from?: string // YYYY-MM-DD, inclusive
  to?: string // YYYY-MM-DD, inclusive
  sort?: string
  dir?: 'asc' | 'desc'
  f?: Record<string, string> // screen-specific filters (status, department, ...); '' = any
  size?: number // rows per page (25, 50, 75 or 100)
}

/** How many rows a page may show; anything else is 25. */
export const PAGE_SIZES = [25, 50, 75, 100] as const
/** The rows cookie (the browser's choice, components/use-paged-list.ts) for pages paged on the server. */
export const ROWS_COOKIE = 'ui_rows'
export const pageSize = (lq: ListQuery | undefined) => (PAGE_SIZES as readonly number[]).includes(Number(lq?.size)) ? Number(lq!.size) : 25

export const isEmptyQuery = (lq: ListQuery) =>
  !lq.q?.trim() && !lq.from && !lq.to && !lq.sort && !Object.values(lq.f ?? {}).some(Boolean)
