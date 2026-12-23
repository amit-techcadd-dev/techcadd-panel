import { sql } from 'drizzle-orm'
import { withTenant } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'
import { listBatches, listTrainers } from '@/modules/academics/service'
import { onlineCovered } from '@/modules/academics/online-cover'
import { incomingTrainerRequests, outgoingTrainerRequests } from '@/modules/academics/trainer-requests'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Batches (as app/(panel)/batches): the running batches with their trainer, days and time, the trainers to pick from,
// requests to teach a batch of another branch (to answer), and what this person may do (the same ticks as the page).
export const GET = staffRoute('Batches', async ({ ctx: { actor, ok } }) => {
  const d = await withTenant(actor, async (tx) => {
    const list = await listBatches(tx, actor)
    return {
      batches: list,
      trainers: await listTrainers(tx, actor),
      requestsOut: ok('trainer', 'batch') ? await outgoingTrainerRequests(tx) : [],
      requestsIn: await incomingTrainerRequests(tx, actor),
      covered: !ok('online', 'batch') && actor.role !== 'super_admin' ? await onlineCovered(tx, actor.branchId) : false,
      // each student once, though a longer class puts them in two batches
      inBatches: Number((await tx.execute<{ n: number }>(sql`select count(distinct m.registration_id)::int as n from batch_members m
        where m.batch_id = any(${`{${list.map((b) => b.id).join(',')}}`}::uuid[])`)).rows[0]?.n ?? 0),
    }
  })
  return plain({
    today: todayIST(), batches: d.batches, trainers: d.trainers, requestsIn: d.requestsIn, requestsOut: d.requestsOut, onlineViewOnly: d.covered, studentsInBatches: d.inBatches,
    can: {
      addMember: ok('members', 'batch') || ok('update', 'registration'), takeOut: ok('members', 'batch'), setTrainer: ok('trainer', 'batch'),
      create: ok('create', 'batch'), edit: ok('update', 'batch'), remove: ok('delete', 'batch'),
    },
  })
})
