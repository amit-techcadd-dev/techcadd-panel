export const dynamic = 'force-dynamic'
import { BatchesPanel } from '@/components/batches-panel'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { listBatches, listTrainers } from '@/modules/academics/service'
import { incomingTrainerRequests, outgoingTrainerRequests } from '@/modules/academics/trainer-requests'
import { cachedCatalogs } from '@/modules/catalog/service'
import { sql } from 'drizzle-orm'
import { branchOnlineBatches, onlineCovered } from '@/modules/academics/online-cover'

// Batches: make a batch (course, days, time), choose its trainer, add students with the day they join the batch.
// Attendance and the syllabus are not marked here: the trainer does that in My Classes.
export default async function Page() {
  const { actor, ok, needsBranch } = await requirePage('Batches')
  const d = await withTenant(actor, async (tx) => {
    const list = await listBatches(tx, actor)
    return {
    catalogs: await cachedCatalogs(tx),
    batches: list,
    trainers: await listTrainers(tx, actor),
    requestsOut: ok('trainer', 'batch') ? await outgoingTrainerRequests(tx) : [],
    requestsIn: await incomingTrainerRequests(tx, actor),
    // each student once, though a longer class puts them in two batches
    // an Online Academic Manager covers this branch: its online batches are theirs (seen here, not changed)
    covered: !ok('online', 'batch') && actor.role !== 'super_admin' ? await onlineCovered(tx, actor.branchId) : false,
    // the online batches of other branches holding this branch's students (their trainer and numbers, no names)
    elsewhere: !ok('online', 'batch') && ok('all', 'batch') ? await branchOnlineBatches(tx, actor.branchId) : [],
    // of the batches listed here (the Online Academic Manager: the online ones)
    inBatches: Number((await tx.execute<{ n: number }>(sql`select count(distinct m.registration_id)::int as n from batch_members m
      where m.batch_id = any(${`{${list.map((b) => b.id).join(',')}}`}::uuid[])`)).rows[0]?.n ?? 0),
  } })
  return <BatchesPanel batches={d.batches} catalogs={d.catalogs} trainers={d.trainers} needsBranch={needsBranch}
    canCreateBatch={ok('create', 'batch')} canDeleteBatch={ok('delete', 'batch')} canEditBatch={ok('update', 'batch')} canAddMember={ok('members', 'batch') || ok('update', 'registration')}
    canTakeOut={ok('members', 'batch')} canSetTrainer={ok('trainer', 'batch')} canOnline={ok('online', 'batch') || (!d.covered && ok('create', 'batch'))} onlineViewOnly={d.covered} canAskTrainer={ok('trainer', 'batch')} requestsOut={d.requestsOut} requestsIn={d.requestsIn} studentsInBatches={d.inBatches}
    onlineElsewhere={d.elsewhere.filter((x) => !d.batches.some((b) => b.id === x.id))} />
}
