import { withTenant } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'
import { listBatches } from '@/modules/academics/service'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'
import { needPage } from '../_lib'

export const dynamic = 'force-dynamic'

// My Classes (?scope=mine: the batches this person teaches, and the classes they take as a stand-in) or Class Management
// (?scope=others: the batches other trainers teach), as app/(panel)/my-classes and class-management list them, with the
// day's exceptions this person may set (Attendance → Holidays / Stand-in trainer).
export const GET = staffRoute(null, async ({ ctx, url }) => {
  const manage = url.searchParams.get('scope') === 'others'
  needPage(ctx, [manage ? 'Class Management' : 'My Classes'])
  const { actor, ok } = ctx
  const batches = await withTenant(actor, (tx) => listBatches(tx, actor, manage ? 'others' : 'mine'))
  return plain({
    manage, today: todayIST(),
    batches: batches.map((b) => ({
      id: b.id, name: b.name, course: b.course, department: b.department, members: b.members, capacity: b.capacity, timing: b.timing, otherBranch: b.otherBranch,
      standIn: b.standIn ?? null, isOnline: b.isOnline, trainer: b.trainer, trainerId: b.trainerId,
      startTime: b.startTime, endTime: b.endTime, days: b.days, room: b.room, classToday: b.classToday, markedToday: b.markedToday, lastClass: b.lastClass,
    })),
    powers: { holiday: ok('holiday', 'attendance'), standIn: ok('standin', 'attendance'), everyBranch: actor.role === 'super_admin' },
  })
})
