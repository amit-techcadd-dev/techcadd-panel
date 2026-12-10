import { decideTimeAskAction } from '@/app/actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'
import { textOrNull } from '../../../_lib'

export const dynamic = 'force-dynamic'

// The counselor answers a new class time: { approve, note? } (turning it down needs a note the trainer sees).
export const POST = staffRoute<{ id: string }>('Trainer Requests', async ({ req, params }) => {
  const b = await body(req)
  unwrap(await decideTimeAskAction(params.id, b.approve === true, textOrNull(b.note)))
})
