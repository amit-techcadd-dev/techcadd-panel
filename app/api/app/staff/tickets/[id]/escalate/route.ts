import { escalateTicketAction } from '@/app/actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// { note }: escalates the ticket to head office by hand, saying why.
export const POST = staffRoute<{ id: string }>('My Tickets', async ({ req, params }) => { unwrap(await escalateTicketAction(params.id, String((await body(req)).note ?? ''))) })
