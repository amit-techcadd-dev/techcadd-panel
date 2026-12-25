import { cancelTrainerChangeAction, decideTrainerChangeAction } from '@/app/actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'
import { textOrNull } from '../../../_lib'

export const dynamic = 'force-dynamic'

// A trainer's "change trainer" request. The academic manager answers it: { toBatchId, note? } moves the student into that
// batch (its trainer teaches them from now on; attendance and syllabus stay), { toBatchId: null, note } turns it down
// (the trainer sees why). The trainer who sent it takes it back with { cancel: true }.
export const POST = staffRoute<{ id: string }>('Trainer Requests', async ({ req, params }) => {
  const b = await body(req)
  if (b.cancel === true) { unwrap(await cancelTrainerChangeAction(params.id)); return null }
  unwrap(await decideTrainerChangeAction(params.id, typeof b.toBatchId === 'string' && b.toBatchId ? b.toBatchId : null, textOrNull(b.note)))
  return null
})
