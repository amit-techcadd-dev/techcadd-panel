import { placeB2bLeadAction } from '@/app/b2b-actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → B2B inbox → Send: { branchId } (placeB2bLeadAction): the partner's lead becomes a lead in that branch
// (source B2B). Returns { enquiryNo, existing } as the panel shows them.
export const POST = staffRoute<{ id: string }>('B2B Partners', async ({ req, params }) => {
  const b = await body(req)
  return unwrap(await placeB2bLeadAction(params.id, typeof b.branchId === 'string' ? b.branchId : '')) ?? null
})
