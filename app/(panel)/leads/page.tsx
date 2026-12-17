export const dynamic = 'force-dynamic'
import { Screen } from '@/components/screen'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { cachedCatalogs } from '@/modules/catalog/service'
import { listEnquiries } from '@/modules/enquiries/service'
import { summaryOf } from '@/modules/reports/service'

// Leads: people who have not visited yet (website, e-mail, other sources). A visit turns a lead into an enquiry.
// With the Website leads tick, the website forms that are not a lead yet are listed above them.
export default async function Page() {
  const { actor, ok, needsBranch, branches } = await requirePage('Leads')
  const d = await withTenant(actor, async (tx) => ({ list: await listEnquiries(tx, actor, { limit: 25, visited: false }), catalogs: await cachedCatalogs(tx), sums: await summaryOf(tx, actor, 'enquiries') }))
  return <Screen name="enquiries" props={{
    mode: 'leads', rows: d.list.rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString(), nextFollowUp: r.nextFollowUp ?? null, callAt: r.callAt?.toISOString() ?? null, visitedAt: r.visitedAt?.toISOString() ?? null })), total: d.list.total, summary: d.sums, catalogs: d.catalogs,
    canCreate: ok('create', 'enquiry'), canUpdate: ok('update', 'enquiry'), can: { followup: ok('followup', 'enquiry'), status: ok('status', 'enquiry'), register: ok('create', 'registration'), reqreg: ok('reqreg', 'enquiry'), take: ok('take', 'lead') }, canDelete: ok('delete', 'enquiry'), needsBranch,
    // with the Website leads tick, the website forms that did not become a lead are shown here too (as on Web Leads)
    webForms: ok('read', 'weblead') ? { branches: branches.filter((b) => b.status === 'active').map((b) => ({ id: b.id, code: b.code, name: b.name })), canAssign: ok('assign', 'weblead'), canEdit: ok('update', 'weblead'), canDelete: ok('delete', 'weblead') } : null,
  }} />
}
