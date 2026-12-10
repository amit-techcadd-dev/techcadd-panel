import { closeTicketAction } from '@/app/actions'
import { unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Closes the ticket (whoever raised it, or whoever handles it).
export const POST = staffRoute<{ id: string }>('My Tickets', async ({ params }) => { unwrap(await closeTicketAction(params.id)) })
