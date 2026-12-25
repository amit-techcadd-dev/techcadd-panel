export const dynamic = 'force-dynamic'
import { TrainerRequestsPanel } from '@/components/trainer-requests-panel'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { listCompleteAsks, listTimeAsks } from '@/modules/academics/trainer-asks'
import { listTrainerChanges } from '@/modules/academics/trainer-change'
import { listBatches } from '@/modules/academics/service'

// What trainers ask about their students: a new class time (the counselor approves it, and the registration takes it)
// and "course complete" (sent once attendance, syllabus and project are done; the academic manager and the counselor
// take it from there). A trainer sees what they sent.
export default async function Page() {
  const { actor, ok } = await requirePage('Trainer Requests')
  const d = await withTenant(actor, async (tx) => ({
    time: await listTimeAsks(tx, actor, true), timeDone: await listTimeAsks(tx, actor, false),
    complete: await listCompleteAsks(tx, actor, true), completeDone: await listCompleteAsks(tx, actor, false),
    change: await listTrainerChanges(tx, actor, true), changeDone: await listTrainerChanges(tx, actor, false),
    // where a student can be moved: every batch this person reaches (with its trainer, time and branch)
    targets: ok('members', 'batch') ? (await listBatches(tx, actor, 'all')).map((b) => ({ id: b.id, name: b.name, course: b.course, department: b.department, trainer: b.trainer, timing: b.timing, days: b.days, startTime: b.startTime, endTime: b.endTime, branch: b.otherBranch, isOnline: b.isOnline, members: b.members, capacity: b.capacity })) : [],
  }))
  return <TrainerRequestsPanel {...d} canDecide={ok('update', 'registration')} canClose={ok('update', 'registration') || ok('all', 'batch')} canComplete={ok('complete', 'registration')} canMove={ok('members', 'batch')} me={actor.userId} />
}
