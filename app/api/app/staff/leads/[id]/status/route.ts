import { transitionEnquiryAction } from '@/app/actions'
import { AppError, body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'
import type { TransitionInput } from '@/modules/enquiries/validators'

export const dynamic = 'force-dynamic'

// Staff app: change a lead's status (the panel's "Change status"): { to, followUpDate?, notJoinedReasonId?, note? }.
// The panel's own action checks the status tick, the legal moves and that Joined only comes from registering.
export const POST = staffRoute<{ id: string }>(null, async ({ req, ctx, params }) => {
  if (!ctx.modules.includes('My Leads') && !ctx.modules.includes('Leads')) throw new AppError(403, 'Your role does not open this page.', 'forbidden')
  const b = await body(req)
  return { status: unwrap(await transitionEnquiryAction({ ...(b as Omit<TransitionInput, 'enquiryId'>), enquiryId: params.id })) }
})
