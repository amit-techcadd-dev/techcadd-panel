import { withTenant } from '@/lib/db/withTenant'
import { isBoardPeriod, trainerBoard, trainerDetail } from '@/modules/academics/trainer-board'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Trainers (as app/(panel)/trainers): ?period=month|last-month|30d|all, ?trainer=<user id> for one trainer's students.
export const GET = staffRoute('Trainers', async ({ ctx: { actor }, url }) => {
  const p = url.searchParams.get('period')
  const period = isBoardPeriod(p) ? p : 'month'
  const t = url.searchParams.get('trainer')
  const trainer = t && /^[0-9a-f-]{36}$/i.test(t) ? t : null
  return plain(await withTenant(actor, async (tx) => ({
    board: await trainerBoard(tx, actor, period),
    detail: trainer ? await trainerDetail(tx, actor, trainer, period) : null,
  })))
})
