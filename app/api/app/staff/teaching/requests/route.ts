import { withTenant } from '@/lib/db/withTenant'
import { listCompleteAsks, listTimeAsks } from '@/modules/academics/trainer-asks'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Requests from Trainers (as app/(panel)/trainer-requests): new class times waiting (and answered in the last 60
// days), course-complete requests (open and closed), and who may answer them. A trainer sees what they sent.
export const GET = staffRoute('Trainer Requests', async ({ ctx: { actor, ok } }) => {
  const d = await withTenant(actor, async (tx) => ({
    time: await listTimeAsks(tx, actor, true), timeDone: await listTimeAsks(tx, actor, false),
    complete: await listCompleteAsks(tx, actor, true), completeDone: await listCompleteAsks(tx, actor, false),
  }))
  return plain({ ...d, can: { decide: ok('update', 'registration'), close: ok('update', 'registration') || ok('all', 'batch'), complete: ok('complete', 'registration') } })
})
