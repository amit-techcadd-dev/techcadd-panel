import { assignCollegeLeadAction } from '@/app/campus-actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → College Leads → "Send — make it a lead": { branchId } (assignCollegeLeadAction, head office). Returns
// { placed, existing, problem }.
export const POST = staffRoute<{ id: string }>('College Leads', async ({ req, params }) => {
  const b = await body(req)
  return unwrap(await assignCollegeLeadAction(params.id, typeof b.branchId === 'string' ? b.branchId : '')) ?? null
})
