export const dynamic = 'force-dynamic'
import { MyCorrections } from '@/components/hr-corrections'
import { HrMyNoProfile, HrMyPanel } from '@/components/hr-my-panel'
import { WeeklyReportCard } from '@/components/hr-weekly-report-card'
import { withTenant } from '@/lib/db/withTenant'
import { requirePage } from '@/lib/panel/base'
import { myCorrections } from '@/modules/hr/corrections'
import { myHr } from '@/modules/hr/my'
import { myReports } from '@/modules/hr/reports'

// My HR: everyone's own attendance, time deducted, leaves and weekly report. No tick needed; only one's own rows.
export default async function Page({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const { actor, user } = await requirePage('My HR')
  const sp = await searchParams
  const d = await withTenant(actor, async (tx) => {
    const hr = await myHr(tx, actor, sp.month)
    return { hr, reports: hr ? await myReports(tx, actor) : null, corrections: hr ? await myCorrections(tx, actor) : [] }
  })
  if (!d.hr) return <HrMyNoProfile name={user.name} />
  return <HrMyPanel d={d.hr} corrections={<MyCorrections rows={d.corrections} today={d.hr.today} />} report={d.reports ? <WeeklyReportCard {...d.reports} /> : null} />
}
