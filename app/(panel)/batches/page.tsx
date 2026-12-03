export const dynamic = 'force-dynamic'
import { BatchesPanel } from '@/components/batches-panel'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { listBatches, listTrainers } from '@/modules/academics/service'
import { incomingTrainerRequests, outgoingTrainerRequests } from '@/modules/academics/trainer-requests'
import { cachedCatalogs } from '@/modules/catalog/service'

// Batches: make a batch (course, days, time), choose its trainer, add students with the day they join the batch.
// Attendance and the syllabus are not marked here: the trainer does that in My Classes.
export default async function Page() {
  const { actor, ok, needsBranch } = await requirePage('Batches')
  const d = await withTenant(actor, async (tx) => ({
    catalogs: await cachedCatalogs(tx),
    batches: await listBatches(tx, actor),
    trainers: await listTrainers(tx),
    requestsOut: ok('trainer', 'batch') ? await outgoingTrainerRequests(tx) : [],
    requestsIn: await incomingTrainerRequests(tx, actor),
  }))
  return <BatchesPanel batches={d.batches} catalogs={d.catalogs} trainers={d.trainers} needsBranch={needsBranch}
    canCreateBatch={ok('create', 'batch')} canDeleteBatch={ok('delete', 'batch')} canEditBatch={ok('update', 'batch')} canAddMember={ok('members', 'batch') || ok('update', 'registration')}
    canTakeOut={ok('members', 'batch')} canSetTrainer={ok('trainer', 'batch')} canOnline={ok('online', 'batch')} canAskTrainer={ok('trainer', 'batch')} requestsOut={d.requestsOut} requestsIn={d.requestsIn} />
}
