import { placeIncomingAction } from '@/app/actions'
import { AppError, body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'
import { str } from '../../transfers/access'

export const dynamic = 'force-dynamic'

// { kind: share|transfer, id, batchId }: the academic manager puts a student who came in into one of the branch's batches.
export const POST = staffRoute('Student Requests', async ({ req }) => {
  const b = await body(req)
  if (b.kind !== 'share' && b.kind !== 'transfer') throw new AppError(400, 'Say whether it is a transfer or a class request', 'bad_request')
  unwrap(await placeIncomingAction(b.kind, str(b.id), str(b.batchId)))
})
