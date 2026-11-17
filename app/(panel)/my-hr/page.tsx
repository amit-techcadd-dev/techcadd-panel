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

// My HR: everyone's own attendance, time deducted, leaves and weekly report. No tick needed; only one's own rows.
export default async function Page({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const { actor, user } = await requirePage('My HR')
  const sp = await searchParams
  const d = await withTenant(actor, async (tx) => {
    const hr = await myHr(tx, actor, sp.month)
    if (!hr) return { hr, reports: null, corrections: [], file: null, week: [] }
    // this week, Monday to Sunday: birthdays and work anniversaries of the branch (names and the day only)
    const mon = weekStartOf(hr.today)
    const sun = new Date(Date.parse(`${mon}T00:00:00Z`) + 6 * 86400000).toISOString().slice(0, 10)
    return { hr, reports: await myReports(tx, actor), corrections: await myCorrections(tx, actor), file: await employeeFile(tx, actor, actor.userId), week: await celebrations(tx, actor, mon, sun) }
  })
  if (!d.hr) return <HrMyNoProfile name={user.name} />
  return <HrMyPanel d={d.hr} corrections={<><MyCorrections rows={d.corrections} today={d.hr.today} />{d.file && <MyFilePanel file={d.file} week={d.week} today={d.hr.today} me={actor.userId} />}</>} report={d.reports ? <WeeklyReportCard {...d.reports} /> : null} />
}
