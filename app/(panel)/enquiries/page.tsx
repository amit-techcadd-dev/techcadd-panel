export const dynamic = 'force-dynamic'
import { Screen } from '@/components/screen'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { cachedCatalogs } from '@/modules/catalog/service'
import { listEnquiries, visitSummary } from '@/modules/enquiries/service'
import { summaryOf } from '@/modules/reports/service'

export default async function Page() {
  const { actor, ok, needsBranch } = await requirePage('Enquiry')
  const d = await withTenant(actor, async (tx) => ({ list: await listEnquiries(tx, actor, { limit: 25, visited: true }), catalogs: await cachedCatalogs(tx), sums: await summaryOf(tx, actor, 'enquiries'), visits: await visitSummary(tx, actor) }))
  return <Screen name="enquiries" props={{
    mode: 'list', rows: d.list.rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString(), nextFollowUp: r.nextFollowUp ?? null, callAt: r.callAt?.toISOString() ?? null, visitedAt: r.visitedAt?.toISOString() ?? null })), total: d.list.total, summary: d.sums, visits: d.visits, catalogs: d.catalogs,
    canCreate: ok('create', 'enquiry'), canUpdate: ok('update', 'enquiry'), can: { followup: ok('followup', 'enquiry'), status: ok('status', 'enquiry'), register: ok('create', 'registration'), reqreg: ok('reqreg', 'enquiry'), take: ok('take', 'lead') }, canDelete: ok('delete', 'enquiry'), needsBranch: needsBranch,
  }} />
}
