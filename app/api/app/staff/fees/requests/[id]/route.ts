import { decideFeeChangeAction } from '@/app/actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Fees → a fee change admissions asked for: accounts approves (the total is changed) or rejects it with a
// reason (decideFeeChangeAction: Fees → Edit). Body: { approve: boolean, note? }
export const POST = staffRoute<{ id: string }>('Fees', async ({ req, params }) => {
  const b = await body(req)
  return unwrap(await decideFeeChangeAction({ requestId: params.id, approve: b.approve === true, note: typeof b.note === 'string' ? b.note : null }))
})
