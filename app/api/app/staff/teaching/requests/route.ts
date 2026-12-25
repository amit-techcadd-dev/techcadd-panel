import { withTenant } from '@/lib/db/withTenant'
import { listBatches } from '@/modules/academics/service'
import { listCompleteAsks, listTimeAsks } from '@/modules/academics/trainer-asks'
import { listTrainerChanges } from '@/modules/academics/trainer-change'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Requests from Trainers (as app/(panel)/trainer-requests): new class times waiting (and answered in the last 60
// days), students a trainer asks to move to another trainer (the academic manager moves them; targets: the batches a
// student can be moved into), course-complete requests (open and closed), and who may answer them. A trainer sees what
// they sent (me: their own id, to take a request back).
export const GET = staffRoute('Trainer Requests', async ({ ctx: { actor, ok } }) => {
  const d = await withTenant(actor, async (tx) => ({
    time: await listTimeAsks(tx, actor, true), timeDone: await listTimeAsks(tx, actor, false),
    complete: await listCompleteAsks(tx, actor, true), completeDone: await listCompleteAsks(tx, actor, false),
    change: await listTrainerChanges(tx, actor, true), changeDone: await listTrainerChanges(tx, actor, false),
    // where a student can be moved: every batch this person reaches (with its trainer, time and branch)
    targets: ok('members', 'batch') ? (await listBatches(tx, actor, 'all')).map((b) => ({ id: b.id, name: b.name, course: b.course, department: b.department, trainer: b.trainer, timing: b.timing, days: b.days, startTime: b.startTime, endTime: b.endTime, branch: b.otherBranch, isOnline: b.isOnline, members: b.members, capacity: b.capacity })) : [],
  }))
  return plain({ ...d, me: actor.userId, can: { decide: ok('update', 'registration'), close: ok('update', 'registration') || ok('all', 'batch'), complete: ok('complete', 'registration'), move: ok('members', 'batch') } })
})
