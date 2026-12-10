import { withTenant } from '@/lib/db/withTenant'
import { AppError } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'
import { listTickets, ticketAssignees, ticketMessages } from '@/modules/support/service'

export const dynamic = 'force-dynamic'

// One help-desk ticket with its thread (oldest first) and, for whoever may assign it, the staff it can be given to.
export const GET = staffRoute<{ id: string }>('Help Desk', async ({ ctx: { actor }, params }) => plain(await withTenant(actor, async (tx) => {
  const ticket = (await listTickets(tx, actor, { scope: 'desk' })).find((t) => t.id === params.id)
  if (!ticket) throw new AppError(404, 'Ticket not found', 'not_found')
  const assignees = ticket.can.manage ? await ticketAssignees(tx, actor, ticket.id).catch(() => null) : null
  // a role that reads the desk but does not answer it sees the ticket, not its thread (as the panel shows the error)
  let messagesError: string | null = null
  const messages = await ticketMessages(tx, actor, ticket.id).catch((e: unknown) => { messagesError = e instanceof Error ? e.message : 'The thread could not be opened'; return null })
  return { ticket, messages, messagesError, assignees }
})))
