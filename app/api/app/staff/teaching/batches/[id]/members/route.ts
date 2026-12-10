import { addBatchMemberAction, removeBatchMemberAction } from '@/app/actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'
import { day, text } from '../../../_lib'

export const dynamic = 'force-dynamic'

// Puts a student in the batch: { registrationId, joinedOn? } (addBatchMemberAction: the academic manager, or the
// counselor who admitted them; the class time must fit the batch).
export const POST = staffRoute<{ id: string }>('Batches', async ({ req, params }) => {
  const b = await body(req)
  unwrap(await addBatchMemberAction(params.id, text(b.registrationId), day(b.joinedOn)))
})

// ?registrationId=: takes the student out of the batch (their attendance and marks stay on their record).
export const DELETE = staffRoute<{ id: string }>('Batches', async ({ params, url }) => {
  unwrap(await removeBatchMemberAction(params.id, url.searchParams.get('registrationId') ?? ''))
})
