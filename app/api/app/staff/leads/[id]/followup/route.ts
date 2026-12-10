import { followUpLeadAction } from '@/app/actions'
import { AppError, body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'
import type { FollowUpLeadInput } from '@/modules/enquiries/validators'

export const dynamic = 'force-dynamic'

// Staff app: a follow-up call on a lead (the panel's "Add follow-up"): { calledAt?, nextFollowUp (YYYY-MM-DD),
// interested?, interestPct?, callRemark? }. The panel's own action checks the follow-up tick and the input.
export const POST = staffRoute<{ id: string }>(null, async ({ req, ctx, params }) => {
  if (!ctx.modules.includes('My Leads') && !ctx.modules.includes('Leads')) throw new AppError(403, 'Your role does not open this page.', 'forbidden')
  const b = await body(req)
  return unwrap(await followUpLeadAction({ ...(b as Omit<FollowUpLeadInput, 'enquiryId'>), enquiryId: params.id }))
})
