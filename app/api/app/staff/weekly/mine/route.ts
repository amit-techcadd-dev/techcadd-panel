import { saveMyReportAction } from '@/app/hr-report-actions'
import { withTenant } from '@/lib/db/withTenant'
import { body, unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'
import { myReports } from '@/modules/hr/reports'
import { myReviews, myWeekFacts, RATING_LABEL } from '@/modules/hr/weekly'

export const dynamic = 'force-dynamic'

// Staff app → My Weekly Report (as app/(panel)/my-weekly-report): this week's report and the earlier ones, last week's
// (due Monday noon), the manager's shared summaries and this week's facts. reports null: no HR profile. Only one's own rows.
export const GET = staffRoute('My Weekly Report', async ({ ctx: { actor } }) => {
  const d = await withTenant(actor, async (tx) => ({ reports: await myReports(tx, actor), reviews: await myReviews(tx, actor), facts: await myWeekFacts(tx, actor) }))
  return plain({ ...d, ratingLabels: RATING_LABEL })
})

// { week, done, nextPlan?, blockers?, selfRating?, highlight? }: writes or changes one's own report of this week or last
// week (saveMyReportAction, as the panel's WeeklyReportCard). Returns { id }.
export const POST = staffRoute('My Weekly Report', async ({ req }) => {
  const b = await body(req)
  const str = (v: unknown) => (typeof v === 'string' ? v : '')
  const rating = Number(b.selfRating)
  return unwrap(await saveMyReportAction({
    week: str(b.week), done: str(b.done), nextPlan: str(b.nextPlan) || null, blockers: str(b.blockers) || null,
    selfRating: Number.isInteger(rating) && rating > 0 ? rating : null, highlight: str(b.highlight) || null,
  }))
})
