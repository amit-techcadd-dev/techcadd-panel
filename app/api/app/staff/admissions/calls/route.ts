import { logCallAction } from '@/app/actions'
import { withTenant } from '@/lib/db/withTenant'
import { pageSize, type ListQuery } from '@/lib/list-query'
import { listCallsPage } from '@/modules/enquiries/service'
import type { LogCallInput } from '@/modules/enquiries/validators'
import { body, unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'
import { oneOf, pageOf, param } from '../shared'

export const dynamic = 'force-dynamic'

// Staff app → Random Call (app/(panel)/calls): the call log, by the panel's own list service (listCallsPage) with the
// filters its toolbar offers. ?q= (name, phone, status, remarks) · follow=overdue|today|upcoming|none · converted=yes|no
// · mine=yes|assigned · status= · interest=yes|no|unset · page= (from 0)
export const GET = staffRoute('Random Call', async ({ ctx, url }) => {
  const { actor, ok } = ctx
  const f = {
    follow: oneOf(param(url, 'follow'), ['overdue', 'today', 'upcoming', 'none'] as const),
    converted: oneOf(param(url, 'converted'), ['yes', 'no'] as const),
    mine: oneOf(param(url, 'mine'), ['yes', 'assigned'] as const),
    status: param(url, 'status'),
    interest: oneOf(param(url, 'interest'), ['yes', 'no', 'unset'] as const),
  }
  const query: ListQuery = { q: param(url, 'q') || undefined, f, ...(f.follow ? { sort: 'followup', dir: 'asc' as const } : {}) }
  const page = pageOf(url)
  const size = pageSize(query)
  const d = await withTenant(actor, async (tx) => {
    const list = await listCallsPage(tx, actor, { query, limit: size, offset: page * size })
    // the day's calls to make (not visited yet), without the search and filters (first page only)
    const due = page === 0 ? {
      today: (await listCallsPage(tx, actor, { query: { f: { follow: 'today', converted: 'no' } }, limit: 1 })).total,
      overdue: (await listCallsPage(tx, actor, { query: { f: { follow: 'overdue', converted: 'no' } }, limit: 1 })).total,
    } : null
    return { list, due }
  })
  return plain({
    rows: d.list.rows, total: d.list.total, summary: d.list.summary, due: d.due, page, size, pages: Math.max(1, Math.ceil(d.list.total / size)),
    // the ticks the Random Call page hands its screen
    can: { create: ok('create', 'call'), edit: ok('update', 'call'), followup: ok('followup', 'call'), promote: ok('create', 'enquiry') },
  })
})

// "Log call": the panel's own action (logCallAction) checks the tick, the branch and the input. Returns the call's id.
export const POST = staffRoute('Random Call', async ({ req }) => {
  const b = await body(req)
  return { id: unwrap(await logCallAction(b as LogCallInput)) }
})
