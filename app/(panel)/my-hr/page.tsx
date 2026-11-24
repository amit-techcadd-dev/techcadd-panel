export const dynamic = 'force-dynamic'
import { MyCorrections } from '@/components/hr-corrections'
import { HrMyNoProfile, HrMyPanel, MyFilePanel } from '@/components/hr-my-panel'
import { WeeklyReportCard } from '@/components/hr-weekly-report-card'
import { withTenant } from '@/lib/db/withTenant'
import { requirePage } from '@/lib/panel/base'
import { myCorrections } from '@/modules/hr/corrections'
import { celebrations, employeeFile } from '@/modules/hr/file'
import { weekStartOf } from '@/modules/hr/days'
import { myHr } from '@/modules/hr/my'
import { myReports } from '@/modules/hr/reports'
import { MyTasksCard } from '@/components/hr-tasks'
import { MyPayslipsCard } from '@/components/hr-payroll'
import { myPayslips } from '@/modules/hr/payroll'
import { myReviews, myWeekFacts } from '@/modules/hr/weekly'
import { LeaveRecommendCard } from '@/components/hr-leave-recommend'
import { MyTeamsCard } from '@/components/hr-groups'
import { myTeams } from '@/modules/hr/groups'
import { leavesToRecommend } from '@/modules/hr/leaves'
import { listTasks } from '@/modules/hr/tasks'
import { ConfirmLocationCard } from '@/components/hr-confirm-location'
import { myPendingConfirm } from '@/modules/hr/face'

// My HR: the employee's one portal - own attendance, time deducted, leaves, corrections, tasks given to them, weekly report
// payslips and personal file. No tick needed; only one's own rows. A login whose only role is Employee lands here.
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
    if (!hr) return { hr, reports: null, corrections: [], file: null, week: [], tasks: [], payslips: [], reviews: [], facts: null }
    // this week, Monday to Sunday: birthdays and work anniversaries of the branch (names and the day only)
    const mon = weekStartOf(hr.today)
    const sun = new Date(Date.parse(`${mon}T00:00:00Z`) + 6 * 86400000).toISOString().slice(0, 10)
    return { hr, reports: await myReports(tx, actor), corrections: await myCorrections(tx, actor), file: await employeeFile(tx, actor, actor.userId), week: await celebrations(tx, actor, mon, sun), tasks: await listTasks(tx, actor, 'mine', { status: 'active' }), payslips: await myPayslips(tx, actor), reviews: await myReviews(tx, actor), facts: await myWeekFacts(tx, actor) }
  })
  if (!d.hr) return <>{toRecommend.length > 0 && <section className="page-container col-page"><LeaveRecommendCard rows={toRecommend} /></section>}<HrMyNoProfile name={user.name} /></>
  return <HrMyPanel d={d.hr} top={<ConfirmLocationCard pending={pending} />} corrections={<><LeaveRecommendCard rows={toRecommend} /><MyTeamsCard teams={teams} /><MyPayslipsCard slips={d.payslips} /><MyCorrections rows={d.corrections} today={d.hr.today} />{d.file && <MyFilePanel file={d.file} week={d.week} today={d.hr.today} me={actor.userId} />}</>} report={<><MyTasksCard tasks={d.tasks} me={actor.userId} today={d.hr.today} can={{ all: ok('read', 'task'), chart: ok('plan', 'task'), anyone: ok('assign', 'task') }} />{d.reports ? <WeeklyReportCard {...d.reports} reviews={d.reviews} facts={d.facts} /> : null}</>} />
}
