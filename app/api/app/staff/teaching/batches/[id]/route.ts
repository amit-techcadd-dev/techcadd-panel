import { loadRosterAction } from '@/app/actions'
import { withTenant } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'
import { listBatches } from '@/modules/academics/service'
import { AppError, unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// One batch as Batches opens it: its row (trainer, days, time, room, seats) and its students today (loadRosterAction).
export const GET = staffRoute<{ id: string }>('Batches', async ({ ctx: { actor }, params }) => {
  const batch = (await withTenant(actor, (tx) => listBatches(tx, actor))).find((b) => b.id === params.id)
  if (!batch) throw new AppError(404, 'This batch was not found (or it is closed).', 'not_found')
  const roster = unwrap(await loadRosterAction(batch.id, todayIST()))
  return plain({ batch, rows: roster?.rows ?? [] })
})
