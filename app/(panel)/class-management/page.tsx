export const dynamic = 'force-dynamic'
import { TrainerPanel } from '@/components/trainer-panel'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { listBatches } from '@/modules/academics/service'
import { can } from '@/lib/auth/permissions'

// Class Management: the batches other trainers teach (for whoever works on every batch), with the same tools as My Classes.
export default async function Page() {
  const { actor, user } = await requirePage('Class Management')
  const batches = await withTenant(actor, (tx) => listBatches(tx, actor, 'others'))
  return <TrainerPanel manage name={user.name} batches={batches.map((b) => ({ id: b.id, name: b.name, course: b.course, department: b.department, members: b.members, timing: b.timing, otherBranch: b.otherBranch, trainer: b.trainer, isOnline: b.isOnline }))}
    powers={{ holiday: can(actor, 'holiday', 'attendance'), standIn: can(actor, 'standin', 'attendance'), everyBranch: actor.role === 'super_admin' }} />
}
