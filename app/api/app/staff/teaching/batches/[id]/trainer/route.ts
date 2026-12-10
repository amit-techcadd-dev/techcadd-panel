import { setBatchTrainerAction } from '@/app/actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'
import { textOrNull } from '../../../_lib'

export const dynamic = 'force-dynamic'

// { trainerId } (null: no trainer): the batch's trainer (Batches → Set the trainer).
export const POST = staffRoute<{ id: string }>('Batches', async ({ req, params }) => {
  const b = await body(req)
  unwrap(await setBatchTrainerAction(params.id, textOrNull(b.trainerId)))
})
