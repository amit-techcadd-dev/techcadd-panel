export const dynamic = 'force-dynamic'
import { TrainerPanel } from '@/components/trainer-panel'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { listBatches } from '@/modules/academics/service'
import { can } from '@/lib/auth/permissions'

// Class Management: the batches other trainers teach (for whoever works on every batch): a grid or list with filters,
// and the picked batch below. Attendance and the syllabus are shown, not marked (only the batch's trainer marks them).
export default async function Page({ searchParams }: { searchParams: Promise<{ batch?: string; tab?: string; day?: string }> }) {
  const sp = await searchParams
  const { actor, user } = await requirePage('Class Management')
  const batches = await withTenant(actor, (tx) => listBatches(tx, actor, 'others'))
  return <TrainerPanel manage name={user.name} batches={batches.map((b) => ({ id: b.id, name: b.name, course: b.course, department: b.department, members: b.members, capacity: b.capacity, timing: b.timing, otherBranch: b.otherBranch, trainer: b.trainer, trainerId: b.trainerId, isOnline: b.isOnline,
    startTime: b.startTime, endTime: b.endTime, days: b.days, room: b.room, classToday: b.classToday, markedToday: b.markedToday, lastClass: b.lastClass }))}
    powers={{ holiday: can(actor, 'holiday', 'attendance'), standIn: can(actor, 'standin', 'attendance'), everyBranch: actor.role === 'super_admin' }} start={{ batch: sp.batch, tab: sp.tab, day: sp.day }} />
}
