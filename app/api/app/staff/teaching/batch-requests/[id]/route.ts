import { decideTrainerRequestAction } from '@/app/actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// A trainer answers a request to teach a batch of another branch: { accept }.
export const POST = staffRoute<{ id: string }>('Batches', async ({ req, params }) => {
  const b = await body(req)
  unwrap(await decideTrainerRequestAction(params.id, b.accept === true, null))
})
