import { withTenant } from '@/lib/db/withTenant'
import type { ListQuery } from '@/lib/list-query'
import { listLogs, logFilters } from '@/modules/audit/service'
import { listBranches } from '@/modules/branches/service'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

const SIZE = 25

// Staff app → Logs (as app/(panel)/logs, the Activity tab): the audit trail, who did what, on which record and when,
// newest first, 25 a page. Read-only, the same listLogs the panel pages with. ?q= (person, action, area or record id),
// ?from=&to= (YYYY-MM-DD), ?entity=, ?action=, ?user= (id), ?branch= (head office: a branch id), ?dir=asc (oldest
// first), ?page= (0 = first). ?filters=1 also sends the areas, actions and people for the filter lists.
export const GET = staffRoute('Logs', async ({ ctx: { actor, isSuper }, url }) => {
  const sp = url.searchParams
  const get = (k: string) => (sp.get(k) ?? '').trim()
  const query: ListQuery = {
    q: get('q'), from: get('from') || undefined, to: get('to') || undefined,
    sort: 'at', dir: get('dir') === 'asc' ? 'asc' : 'desc',
    // listLogs cleans every value itself (cleanQuery): junk ids and bad dates are dropped
    f: { entity: get('entity'), action: get('action'), user: get('user'), branch: isSuper ? get('branch') : '' },
  }
  const page = Math.max(0, Math.floor(Number(sp.get('page')) || 0))
  const d = await withTenant(actor, async (tx) => ({
    list: await listLogs(tx, actor, { query, limit: SIZE, offset: page * SIZE }),
    filters: sp.get('filters') === '1' ? await logFilters(tx, actor) : null,
    branches: isSuper && sp.get('filters') === '1' ? await listBranches(tx) : [],
  }))
  return plain({
    rows: d.list.rows, total: d.list.total, page, size: SIZE, filters: d.filters,
    // head office sees every branch's log, so it gets the branch filter (as the panel page)
    branches: d.branches.map((b) => ({ id: b.id, code: b.code, name: b.name })),
  })
})
