import { eq } from 'drizzle-orm'
import { updateLeadAction } from '@/app/actions'
import { enquiries } from '@/lib/db/schema'
import { withTenant } from '@/lib/db/withTenant'
import { AppError, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Staff app: "Mark visited": the person came to the office, so the lead becomes a visited enquiry. As the panel's
// button does (enquiries-panel.tsx markVisited), the lead keeps its details and only the visit is added; the lead's
// details are read here rather than taken from the app. The panel's own action checks the update tick.
export const POST = staffRoute<{ id: string }>(null, async ({ ctx, params }) => {
  if (!ctx.modules.includes('My Leads') && !ctx.modules.includes('Leads')) throw new AppError(403, 'Your role does not open this page.', 'forbidden')
  if (!UUID.test(params.id)) throw new AppError(404, 'Lead not found', 'not_found')
  const [r] = await withTenant(ctx.actor, (tx) => tx.select({
    interested: enquiries.interested, interestPct: enquiries.interestPct, callDone: enquiries.callDone, callAt: enquiries.callAt, callRemark: enquiries.callRemark,
    location: enquiries.location, interestedBranchId: enquiries.interestedBranchId, categoryId: enquiries.categoryId,
  }).from(enquiries).where(eq(enquiries.id, params.id)))
  if (!r) throw new AppError(404, 'Lead not found', 'not_found')
  return unwrap(await updateLeadAction({ enquiryId: params.id, lead: { ...r, visited: true, callAt: r.callAt?.toISOString() ?? null } }))
})
