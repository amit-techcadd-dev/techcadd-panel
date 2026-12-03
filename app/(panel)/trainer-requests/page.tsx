export const dynamic = 'force-dynamic'
import { TrainerRequestsPanel } from '@/components/trainer-requests-panel'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { listCompleteAsks, listTimeAsks } from '@/modules/academics/trainer-asks'

// What trainers ask about their students: a new class time (the counselor approves it, and the registration takes it)
// and "course complete" (sent once attendance, syllabus and project are done; the academic manager and the counselor
// take it from there). A trainer sees what they sent.
export default async function Page() {
  const { actor, ok } = await requirePage('Trainer Requests')
  const d = await withTenant(actor, async (tx) => ({
    time: await listTimeAsks(tx, actor, true), timeDone: await listTimeAsks(tx, actor, false),
    complete: await listCompleteAsks(tx, actor, true), completeDone: await listCompleteAsks(tx, actor, false),
  }))
  return <TrainerRequestsPanel {...d} canDecide={ok('update', 'registration')} canClose={ok('update', 'registration') || ok('all', 'batch')} canComplete={ok('complete', 'registration')} />
}
