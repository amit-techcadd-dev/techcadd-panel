import { rejectB2bLeadAction } from '@/app/b2b-actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → B2B inbox → Turn down: { reason } (rejectB2bLeadAction; the partner sees the reason in their portal).
export const POST = staffRoute<{ id: string }>('B2B Partners', async ({ req, params }) => {
  const b = await body(req)
  unwrap(await rejectB2bLeadAction(params.id, typeof b.reason === 'string' ? b.reason : ''))
  return null
})
