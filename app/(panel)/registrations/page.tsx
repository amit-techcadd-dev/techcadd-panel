export const dynamic = 'force-dynamic'
import { Screen } from '@/components/screen'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { loadCatalogs } from '@/modules/catalog/service'
import { listRegistrations } from '@/modules/registrations/service'
import { mayRequestTransfer, transferTargets } from '@/modules/registrations/transfer'
import { mayAskShare } from '@/modules/registrations/shares'
import { summaries } from '@/modules/reports/service'

export default async function Page() {
  const { actor, ok, needsBranch } = await requirePage('Registration')
  const d = await withTenant(actor, async (tx) => ({ list: await listRegistrations(tx, actor, { limit: 25 }), catalogs: await loadCatalogs(tx), sums: await summaries(tx, actor) }))
  return <Screen name="registrations" props={{
    mode: 'list', rows: d.list.rows.map((r) => ({ ...r, enrollmentDate: String(r.enrollmentDate) })), total: d.list.total, summary: d.sums.registrations, catalogs: d.catalogs,
    canCreate: ok('create', 'registration'), canUpdate: ok('update', 'registration'), canReactivate: ok('approve', 'registration'), canDelete: ok('delete', 'registration'), needsBranch,
    transferBranches: mayRequestTransfer(actor) && actor.branchId ? await transferTargets(actor) : [],
    shareBranches: mayAskShare(actor) && actor.branchId && !actor.ownOnly ? await transferTargets(actor) : [],
  }} />
}
