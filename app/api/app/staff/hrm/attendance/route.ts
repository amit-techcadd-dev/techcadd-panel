import { withTenant } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'
import { attendanceReport, coreToday, mayEditTimes } from '@/modules/hr/attendance'
import { listCorrections } from '@/modules/hr/corrections'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

const ISO = /^\d{4}-\d{2}-\d{2}$/

// Staff app → Staff Attendance (as app/(panel)/hr/attendance, the "days" view for one day): the branch's board for a day
// (today unless ?day=), its totals, the employees under admin (present or not), and the attendance corrections (waiting
// first, then the last 60 days). The branch is the one the app works in (X-Branch; head office: all or the one picked).
export const GET = staffRoute('Staff Attendance', async ({ ctx: { actor, ok, isSuper }, url }) => {
  const today = todayIST()
  const raw = url.searchParams.get('day')
  const day = raw && ISO.test(raw) && raw <= today ? raw : today
  const branchId = isSuper ? actor.branchId : null
  const d = await withTenant(actor, async (tx) => ({
    report: await attendanceReport(tx, actor, { from: day, to: day, branchId }),
    core: !isSuper ? await coreToday(tx, actor, branchId) : [],
    corrections: await listCorrections(tx, actor, { branchId }),
  }))
  const rows = d.report.rows.map((r) => ({
    userId: r.userId, name: r.name, empCode: r.empCode, department: r.department, branch: r.branch, day: r.day,
    shift: { start: r.shift.start, end: r.shift.end, season: r.shift.season ?? null }, checkIn: r.checkIn, checkOut: r.checkOut, inSource: r.inSource, outSource: r.outSource,
    wfh: r.wfh, markedPresent: r.markedPresent, presentReason: r.presentReason, holiday: r.holiday,
    leave: r.leave ? { typeName: r.leave.typeName ?? null, halfDay: r.leave.halfDay, hours: r.leave.hours ?? null } : null,
    type: r.info.type, tone: r.info.tone, lateMins: r.info.timing.lateMins, earlyLeaveMins: r.info.timing.earlyLeaveMins,
    workedMins: r.info.workedMins, deductionMins: r.info.deductionMins,
    shortOut: r.shortLeaves.some((s) => !s.back), confirm: r.confirm,
  }))
  return plain({
    day, today, rows, summary: d.report.summary, core: d.core, corrections: d.corrections,
    me: actor.userId, multiBranch: isSuper && !actor.branchId,
    // times: change a day's check-in / check-out (head office needs no reason)
    can: { decide: ok('correct', 'staff'), present: ok('present', 'staff'), times: mayEditTimes(actor), needReason: actor.role !== 'super_admin' },
  })
})
