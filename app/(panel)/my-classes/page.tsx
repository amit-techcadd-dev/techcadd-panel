export const dynamic = 'force-dynamic'
import { TrainerPanel } from '@/components/trainer-panel'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { listBatches } from '@/modules/academics/service'
import { can } from '@/lib/auth/permissions'

// My Classes: the batches this person teaches (the academic manager's other batches are in Class Management).
export default async function Page({ searchParams }: { searchParams: Promise<{ batch?: string; tab?: string; day?: string }> }) {
  const sp = await searchParams
  const { actor, user } = await requirePage('My Classes')
  const batches = await withTenant(actor, (tx) => listBatches(tx, actor, 'mine'))
  return <TrainerPanel name={user.name} batches={batches.map((b) => ({ id: b.id, name: b.name, course: b.course, department: b.department, members: b.members, timing: b.timing, otherBranch: b.otherBranch, standIn: b.standIn, isOnline: b.isOnline }))}
    powers={{ holiday: can(actor, 'holiday', 'attendance'), standIn: can(actor, 'standin', 'attendance'), everyBranch: actor.role === 'super_admin' }} start={{ batch: sp.batch, tab: sp.tab, day: sp.day }} />
}
