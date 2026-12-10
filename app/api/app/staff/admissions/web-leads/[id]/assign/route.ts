import { assignWebLeadAction } from '@/app/actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app: "Send — make it a lead" (head office): the website form becomes a lead in that branch. { branchId }.
// The panel's own action checks the tick, the branch and the number. Sends back { placed, existing, problem }.
export const POST = staffRoute<{ id: string }>('Web Leads', async ({ req, params }) => {
  const b = await body(req)
  return unwrap(await assignWebLeadAction(params.id, typeof b.branchId === 'string' ? b.branchId : ''))
})
