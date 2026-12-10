import { withTenant } from '@/lib/db/withTenant'
import { pageSize, type ListQuery } from '@/lib/list-query'
import { listEnquiries } from '@/modules/enquiries/service'
import { AppError } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app: the counselor's leads. scope=mine is the My Leads page (assigned to me, any branch), scope=leads the
// branch's Leads page (not visited yet), scope=visited the Visited Enquiry page (came to the office) and scope=all the
// Enquiry Update page (any lead or enquiry, found by phone). The same service, options and ticks as those pages
// (app/(panel)/my-leads, leads, enquiries, enquiries/update), so the app lists exactly what the panel lists.
// ?q= search (name, phone, lead no.) · status= · follow=overdue|today|upcoming|none · visited=yes|no (scope=all) · sort= · dir= · page= (from 0) · size=
export const GET = staffRoute(null, async ({ ctx, url }) => {
  type Scope = 'mine' | 'leads' | 'visited' | 'all'
  const scopes = [ctx.modules.includes('My Leads') && 'mine', ctx.modules.includes('Leads') && 'leads', ctx.modules.includes('Enquiry') && 'visited', ctx.modules.includes('Enquiry Update') && 'all'].filter(Boolean) as Scope[]
  if (!scopes.length) throw new AppError(403, 'Your role does not open this page.', 'forbidden')
  const asked = url.searchParams.get('scope')
  const scope: Scope = asked === 'mine' || asked === 'leads' || asked === 'visited' || asked === 'all' ? asked : scopes[0]
  if (!scopes.includes(scope)) throw new AppError(403, 'Your role does not open this page.', 'forbidden')
  const p = (k: string) => url.searchParams.get(k)?.trim() || undefined
  const dir = p('dir')
  // only the filters the app offers; the service whitelists every value again
  const query: ListQuery = { q: p('q'), sort: p('sort'), dir: dir === 'asc' || dir === 'desc' ? dir : undefined, size: Number(p('size')) || undefined, f: { status: p('status') ?? '', follow: p('follow') ?? '', ...(scope === 'all' ? { visited: p('visited') ?? '' } : {}) } }
  const page = Math.max(0, Math.floor(Number(p('page')) || 0))
  const size = pageSize(query)
  // as each page asks: My Leads = mine, Leads = not visited yet, Visited Enquiry = visited, Enquiry Update = any
  const opts = scope === 'mine' ? { mine: true } : scope === 'leads' ? { visited: false } : scope === 'visited' ? { visited: true } : {}
  const { actor, ok } = ctx
  const d = await withTenant(actor, async (tx) => {
    const list = await listEnquiries(tx, actor, { ...opts, query, limit: size, offset: page * size })
    // the day's work, without the search and filters: follow-ups due today and overdue (first page only)
    const due = page === 0 ? {
      today: (await listEnquiries(tx, actor, { ...opts, query: { f: { follow: 'today' } }, limit: 1 })).total,
      overdue: (await listEnquiries(tx, actor, { ...opts, query: { f: { follow: 'overdue' } }, limit: 1 })).total,
    } : null
    return { list, due }
  })
  return plain({
    scope, scopes, rows: d.list.rows, total: d.list.total, summary: d.list.summary, due: d.due, page, size, pages: Math.max(1, Math.ceil(d.list.total / size)),
    // the ticks the page hands its screen (can: { followup, status, register, reqreg, take }); update = Edit / Mark visited
    can: { followup: ok('followup', 'enquiry'), status: ok('status', 'enquiry'), register: ok('create', 'registration'), reqreg: ok('reqreg', 'enquiry'), take: ok('take', 'lead'), update: ok('update', 'enquiry') },
  })
})
