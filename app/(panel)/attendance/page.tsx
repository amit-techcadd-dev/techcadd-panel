export const dynamic = 'force-dynamic'
import { Screen } from '@/components/screen'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { listBatches, listTrainers } from '@/modules/academics/service'
import { loadCatalogs } from '@/modules/catalog/service'

export default async function Page() {
  const { actor, ok, needsBranch } = await requirePage('Attendance')
  const d = await withTenant(actor, async (tx) => ({ batches: await listBatches(tx, actor), trainers: await listTrainers(tx), catalogs: await loadCatalogs(tx) }))
  return <Screen name="attendance" props={{
    batches: d.batches, catalogs: d.catalogs, trainers: d.trainers, canCreateBatch: ok('create', 'batch'), canMark: ok('create', 'attendance'), canApproveCapstone: ok('update', 'assessment'), needsBranch,
  }} />
}
