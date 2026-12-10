import { saveReviewAction } from '@/app/hr-report-actions'
import { withTenant } from '@/lib/db/withTenant'
import { personWeek, RATING_LABEL } from '@/modules/hr/weekly'
import { AppError, body, unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Weekly Reports → one person's week (as app/(panel)/weekly-reports/[userId]): their report, the week's
// facts, the manager's summary and the weeks before. ?week= (a Monday; none: this week).
export const GET = staffRoute<{ userId: string }>('Weekly Reports', async ({ ctx: { actor }, params, url }) => {
  const d = await withTenant(actor, (tx) => personWeek(tx, actor, params.userId, url.searchParams.get('week'))).catch((e: unknown) => {
    throw new AppError(404, e instanceof Error && e.message ? e.message : 'Employee not found', 'not_found')
  })
  return plain({ ...d, ratingLabels: RATING_LABEL })
})

// { week, rating?, wentWell?, toImprove?, goalsNext?, share? }: the manager's summary of this person's week, saved as a
// draft or shared (saveReviewAction: "Review" tick, same branch, never one's own). Returns { id, status }.
export const POST = staffRoute<{ userId: string }>('Weekly Reports', async ({ req, params }) => {
  const b = await body(req)
  const str = (v: unknown) => (typeof v === 'string' ? v : null)
  const rating = Number(b.rating)
  return unwrap(await saveReviewAction({
    userId: params.userId, week: str(b.week) ?? '', rating: Number.isInteger(rating) && rating > 0 ? rating : null,
    wentWell: str(b.wentWell), toImprove: str(b.toImprove), goalsNext: str(b.goalsNext), share: b.share === true,
  }))
})
