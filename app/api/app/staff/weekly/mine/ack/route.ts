import { ackReviewAction } from '@/app/hr-report-actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → My Weekly Report → acknowledge the manager's shared summary of a week (ackReviewAction). { week, reply? }
export const POST = staffRoute('My Weekly Report', async ({ req }) => {
  const b = await body(req)
  return unwrap(await ackReviewAction(typeof b.week === 'string' ? b.week : '', typeof b.reply === 'string' ? b.reply : '')) ?? null
})
