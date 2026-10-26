import { raiseTicketAction } from '@/app/actions'
import { withTenant } from '@/lib/db/withTenant'
import { appRoute, body, unwrap } from '@/modules/portal/app-api'
import { listTickets, type RaiseTicketInput } from '@/modules/support/service'

export const dynamic = 'force-dynamic'

// The student's own tickets, newest first.
export const GET = appRoute(async ({ ctx: { actor } }) => withTenant(actor, (tx) => listTickets(tx, actor)))

// { category, subject, body, registrationId? }: raises a ticket with the branch office.
export const POST = appRoute(async ({ req }) => unwrap(await raiseTicketAction((await body(req)) as RaiseTicketInput)))
