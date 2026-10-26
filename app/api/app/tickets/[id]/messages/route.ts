import { replyTicketAction, ticketMessagesAction } from '@/app/actions'
import { appRoute, body, unwrap } from '@/modules/portal/app-api'

export const dynamic = 'force-dynamic'

// A ticket's thread, oldest first.
export const GET = appRoute<{ id: string }>(async ({ params }) => unwrap(await ticketMessagesAction(params.id)))

// { body }: the student replies in their ticket.
export const POST = appRoute<{ id: string }>(async ({ req, params }) => { unwrap(await replyTicketAction(params.id, String((await body(req)).body ?? ''))) })
