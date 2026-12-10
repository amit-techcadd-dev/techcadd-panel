import { replyTicketAction } from '@/app/actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// { body }: a reply in the ticket's thread (whoever raised it, or whoever handles it; replyTicket decides).
export const POST = staffRoute<{ id: string }>('My Tickets', async ({ req, params }) => { unwrap(await replyTicketAction(params.id, String((await body(req)).body ?? ''))) })
