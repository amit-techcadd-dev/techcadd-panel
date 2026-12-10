import { followUpCallAction } from '@/app/actions'
import type { FollowUpCallInput } from '@/modules/enquiries/validators'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app: a follow-up call on a random call (the panel's "Add follow-up"): { calledAt?, status, interested?,
// interestPct?, expectedVisitDate?, deadReason?, callRemark?, categoryId?, remarks?, nextFollowUp? }.
// The panel's own action checks the follow-up tick and the input.
export const POST = staffRoute<{ id: string }>('Random Call', async ({ req, params }) => {
  const b = await body(req)
  return unwrap(await followUpCallAction({ ...(b as Omit<FollowUpCallInput, 'callId'>), callId: params.id }))
})
