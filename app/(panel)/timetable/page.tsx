export const dynamic = 'force-dynamic'
import { Screen } from '@/components/screen'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { timetable } from '@/modules/academics/service'

export default async function Page() {
  const { actor, ok } = await requirePage('Timetable')
  const entries = await withTenant(actor, (tx) => timetable(tx, actor))
  return <Screen name="timetable" props={{ entries, isTrainer: !ok('create', 'batch') }} />
}
