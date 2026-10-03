export const dynamic = 'force-dynamic'
import { Screen } from '@/components/screen'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { loadCatalogs } from '@/modules/catalog/service'
import { certificatePage } from '@/modules/certificates/service'
import { summaries } from '@/modules/reports/service'

export default async function Page() {
  const { actor, ok } = await requirePage('Students')
  const d = await withTenant(actor, async (tx) => ({ certs: await certificatePage(tx, actor, { limit: 25 }), sums: await summaries(tx, actor), departments: (await loadCatalogs(tx)).departments }))
  return <Screen name="students" props={{
    rows: d.certs.rows, total: d.certs.total, summary: d.sums.students, departments: d.departments,
    canRequest: ok('create', 'certificate'), canApprove: ok('approve', 'certificate'), canClear: ok('clear', 'certificate'), canCreateLogin: ok('create', 'user'),
  }} />
}
