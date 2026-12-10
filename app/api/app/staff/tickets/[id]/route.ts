import { withTenant } from '@/lib/db/withTenant'
import { AppError } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'
import { listTickets, ticketMessages } from '@/modules/support/service'

export const dynamic = 'force-dynamic'

// One of my tickets (raised by me, or given to me) with its thread, oldest first.
export const GET = staffRoute<{ id: string }>('My Tickets', async ({ ctx: { actor }, params }) => plain(await withTenant(actor, async (tx) => {
  const ticket = (await listTickets(tx, actor, { scope: 'mine' })).find((t) => t.id === params.id)
  if (!ticket) throw new AppError(404, 'Ticket not found', 'not_found')
  return { ticket, messages: await ticketMessages(tx, actor, ticket.id) }
})))
