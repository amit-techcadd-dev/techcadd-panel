import { closeHelpAction, offerHelpAction, removeRecordAction, withdrawOfferAction } from '@/app/actions'
import { AppError, body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'
import { textOrNull } from '../../_lib'

export const dynamic = 'force-dynamic'

// { action: 'offer', message? } "I can help"; 'withdraw' the offer; 'done' (the chosen trainer) the help is given.
export const POST = staffRoute<{ id: string }>('Project Help', async ({ req, params }) => {
  const b = await body(req)
  if (b.action === 'offer') return unwrap(await offerHelpAction(params.id, textOrNull(b.message))) ?? null
  if (b.action === 'withdraw') return unwrap(await withdrawOfferAction(params.id)) ?? null
  if (b.action === 'done') return unwrap(await closeHelpAction(params.id, 'done')) ?? null
  throw new AppError(400, 'Unknown action', 'bad_request')
})

// Removes the request (Help desk → Delete), as the page's delete button.
export const DELETE = staffRoute<{ id: string }>('Project Help', async ({ params }) => {
  unwrap(await removeRecordAction('help_request', params.id))
})
