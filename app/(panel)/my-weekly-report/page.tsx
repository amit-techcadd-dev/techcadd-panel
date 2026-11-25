export const dynamic = 'force-dynamic'
import Link from 'next/link'
import { WeeklyReportCard } from '@/components/hr-weekly-report-card'
import { withTenant } from '@/lib/db/withTenant'
import { requirePage } from '@/lib/panel/base'
import { myReports } from '@/modules/hr/reports'
import { myReviews, myWeekFacts } from '@/modules/hr/weekly'

// My Weekly Report: the employee's own weekly report on a page of its own (it was a card in My HR): write the week,
// rate oneself, see the manager's summary and acknowledge it. Only one's own rows.
export default async function Page() {
  const { actor } = await requirePage('My Weekly Report')
  const d = await withTenant(actor, async (tx) => ({ reports: await myReports(tx, actor), reviews: await myReviews(tx, actor), facts: await myWeekFacts(tx, actor) }))
  return (
    <section className="page-container col-page">
      <div className="page-heading"><div>
        <p className="eyebrow">HR / My Weekly Report</p>
        <h1>My weekly report</h1>
        <p className="subheading">Write what you did this week and rate yourself; your manager adds a summary, which you acknowledge. Your attendance and tasks: <Link href="/my-hr">My HR</Link>.</p>
      </div></div>
      {d.reports ? <WeeklyReportCard {...d.reports} reviews={d.reviews} facts={d.facts} /> : <div className="panel"><p className="section-hint">You have no HR profile yet: ask HR to add you as an employee.</p></div>}
    </section>
  )
}
