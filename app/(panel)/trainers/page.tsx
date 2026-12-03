export const dynamic = 'force-dynamic'
import { TrainersPanel } from '@/components/trainers-panel'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { isBoardPeriod, trainerBoard, trainerDetail } from '@/modules/academics/trainer-board'

// Trainers (the academic managers, tick "Trainers overview"): students in numbers, a line per branch for the Online
// Academic Manager and head office, every trainer, and one trainer's students in full. ?period=month|last-month|30d|all
// &trainer=<user id> &flagged=1
export default async function Page({ searchParams }: { searchParams: Promise<{ period?: string; trainer?: string; flagged?: string }> }) {
  const { actor } = await requirePage('Trainers')
  const sp = await searchParams
  const period = isBoardPeriod(sp.period) ? sp.period : 'month'
  const trainer = sp.trainer && /^[0-9a-f-]{36}$/i.test(sp.trainer) ? sp.trainer : null
  const d = await withTenant(actor, async (tx) => ({
    board: await trainerBoard(tx, actor, period),
    detail: trainer ? await trainerDetail(tx, actor, trainer, period) : null,
  }))
  return <TrainersPanel board={d.board} detail={d.detail} flagged={sp.flagged === '1'} />
}
