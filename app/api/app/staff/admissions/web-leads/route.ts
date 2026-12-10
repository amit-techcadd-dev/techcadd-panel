import { withTenant } from '@/lib/db/withTenant'
import { listBranches } from '@/modules/branches/service'
import { isMobile } from '@/modules/people/phone'
import { listWebLeads } from '@/modules/web-leads/service'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'
import { oneOf, param } from '../shared'

export const dynamic = 'force-dynamic'

const SIZE = 25

// Staff app → Web Leads (app/(panel)/web-leads): forms from the institute websites, by the panel's own service (head
// office: every website; a branch: what was given to it, by RLS). ?q= (name, phone, e-mail) · site= · state=waiting|
// placed|problem · offset= . With the branches a form can be sent to and the ticks the page hands its screen.
export const GET = staffRoute('Web Leads', async ({ ctx, url }) => {
  const { actor, ok, isSuper } = ctx
  const offset = Math.max(0, Math.floor(Number(url.searchParams.get('offset')) || 0))
  const d = await withTenant(actor, async (tx) => ({
    list: await listWebLeads(tx, actor, { q: param(url, 'q') || undefined, site: param(url, 'site', 200) || undefined, state: oneOf(param(url, 'state'), ['waiting', 'placed', 'problem'] as const) || undefined, limit: SIZE, offset }),
    branches: ok('assign', 'weblead') ? (await listBranches(tx)).filter((b) => b.status === 'active').map((b) => ({ id: b.id, code: b.code, name: b.name })) : [],
  }))
  return plain({
    rows: d.list.rows.map((r) => ({ ...r, mobile: isMobile(r.phone) })), total: d.list.total, sites: d.list.sites, branches: d.branches, size: SIZE, offset,
    isHeadOffice: isSuper,
    can: { assign: ok('assign', 'weblead'), edit: ok('update', 'weblead'), delete: ok('delete', 'weblead'), openLead: ok('read', 'enquiry') },
  })
})
