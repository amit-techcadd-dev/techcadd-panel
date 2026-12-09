export const dynamic = 'force-dynamic'
import { MyCorrections } from '@/components/hr-corrections'
import { HrMyNoProfile, HrMyPanel, MyFilePanel } from '@/components/hr-my-panel'
import Link from 'next/link'
import { NotebookPen } from 'lucide-react'
import { StaffBoardsCard } from '@/components/hr-leaderboard'
import { withSystem, withTenant } from '@/lib/db/withTenant'
import { staffLeaderboards } from '@/modules/hr/leaderboard'
import { requirePage } from '@/lib/panel/base'
import { myCorrections } from '@/modules/hr/corrections'
import { celebrations, employeeFile } from '@/modules/hr/file'
import { weekStartOf } from '@/modules/hr/days'
import { myHr } from '@/modules/hr/my'
import { MyTasksCard } from '@/components/hr-tasks'
import { MyPayslipsCard } from '@/components/hr-payroll'
import { myPayslips } from '@/modules/hr/payroll'
import { LeaveRecommendCard } from '@/components/hr-leave-recommend'
import { MyTeamsCard } from '@/components/hr-groups'
import { myTeams } from '@/modules/hr/groups'
import { leavesToRecommend } from '@/modules/hr/leaves'
import { listTasks } from '@/modules/hr/tasks'
import { ConfirmLocationCard } from '@/components/hr-confirm-location'
import { myPendingConfirm, phoneAttendanceState } from '@/modules/hr/face'
import { PhoneAttendance } from '@/components/hr-phone-attendance'

// My HR: the employee's one portal - their summary (leaves left and taken, late days and what they cost), own
// attendance, leaves, corrections, tasks given to them, payslips, personal file and the branch's leaderboards (tasks,
// students). The weekly report has its own page (My Weekly Report). No tick needed; only one's own rows. A login whose only role is Employee lands here.
export default async function Page({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const { actor, user, ok } = await requirePage('My HR')
  const sp = await searchParams
  // the leaves of the branch waiting for this person's word (leave chain), whatever else they have
  const toRecommend = await withTenant(actor, (tx) => leavesToRecommend(tx)).catch(() => [])
  const teams = await withTenant(actor, (tx) => myTeams(tx, actor)).catch(() => [])
  // today's card tap waiting for the phone's confirmation (15 minutes, inside the branch)
  const pending = await withTenant(actor, (tx) => myPendingConfirm(tx, actor)).catch(() => null)
  const d = await withTenant(actor, async (tx) => {
    const hr = await myHr(tx, actor, sp.month)
    if (!hr) return { hr, corrections: [], file: null, week: [], tasks: [], payslips: [] }
    // this week, Monday to Sunday: birthdays and work anniversaries of the branch (names and the day only)
    const mon = weekStartOf(hr.today)
    const sun = new Date(Date.parse(`${mon}T00:00:00Z`) + 6 * 86400000).toISOString().slice(0, 10)
    return { hr, corrections: await myCorrections(tx, actor), file: await employeeFile(tx, actor, actor.userId), week: await celebrations(tx, actor, mon, sun), tasks: await listTasks(tx, actor, 'mine', { status: 'active' }), payslips: await myPayslips(tx, actor) }
  })
  // the branch's leaderboards for the month shown: names and counts only, read on the server's own connection
  // attendance from the phone: their face must be saved first (at the branch tablet); card-only people use the card
  const phone = d.hr ? await withSystem((sys) => phoneAttendanceState(sys, actor.userId)).catch(() => null) : null
  const boards = actor.branchId && d.hr ? await withSystem((sys) => staffLeaderboards(sys, actor.branchId!, d.hr!.month, d.hr!.today)).catch(() => null) : null
  if (!d.hr) return <>{toRecommend.length > 0 && <section className="page-container col-page"><LeaveRecommendCard rows={toRecommend} /></section>}<HrMyNoProfile name={user.name} /></>
  return <HrMyPanel d={d.hr} top={<ConfirmLocationCard pending={pending} />} phone={phone && d.hr.profile.isActive ? <PhoneAttendance checkedIn={!!d.hr.todayRec?.checkIn} checkedOut={!!d.hr.todayRec?.checkOut} hasFace={phone.hasFace} cardOnly={phone.cardOnly} free={d.hr.todayRec?.freeTime ? { ...d.hr.todayRec.freeTime, out: d.hr.todayRec.breakOut ?? null, back: d.hr.todayRec.breakIn ?? null } : null} short={{ now: d.hr.shortNow, today: d.hr.shortToday, left: d.hr.shortLeave.left, allowed: d.hr.shortLeave.allowed }} /> : null} corrections={<><LeaveRecommendCard rows={toRecommend} /><MyTeamsCard teams={teams} /><MyPayslipsCard slips={d.payslips} /><MyCorrections rows={d.corrections} today={d.hr.today} />{d.file && <MyFilePanel file={d.file} week={d.week} today={d.hr.today} me={actor.userId} />}</>} report={<><MyTasksCard tasks={d.tasks} me={actor.userId} today={d.hr.today} can={{ all: ok('read', 'task'), chart: ok('plan', 'task'), anyone: ok('assign', 'task') }} /><div className="panel"><div className="panel-header"><div><h2>Weekly report</h2><span>Write your week, rate yourself and see your manager’s summary.</span></div><Link className="button primary" href="/my-weekly-report"><NotebookPen size={15} /> My weekly report</Link></div></div>{boards && <StaffBoardsCard boards={boards} me={actor.userId} />}</>} />
}
