import { raiseInternalTicketAction } from '@/app/actions'
import { withTenant } from '@/lib/db/withTenant'
import { body, unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'
import { INTERNAL_CATEGORIES, listTickets, PRIORITIES, TICKET_CATEGORIES, type InternalTicketInput } from '@/modules/support/service'

export const dynamic = 'force-dynamic'

// Staff app, My Tickets (as app/(panel)/my-tickets): the internal tickets this person raised and the tickets given to
// them; with the categories and priorities for "Raise a ticket".
export const GET = staffRoute('My Tickets', async ({ ctx: { actor, isSuper } }) => {
  const tickets = await withTenant(actor, (tx) => listTickets(tx, actor, { scope: 'mine' }))
  return plain({
    tickets,
    categories: Object.fromEntries([...TICKET_CATEGORIES, ...INTERNAL_CATEGORIES].map((c) => [c.key, c.label])),
    internalCategories: INTERNAL_CATEGORIES.map((c) => ({ key: c.key, label: c.label })),
    priorities: PRIORITIES.map((p) => ({ ...p })),
    showBranch: isSuper && !actor.branchId, me: actor.userId,
  })
})

// { category, subject, priority?, toHeadOffice?, body }: raises an internal ticket (to the branch manager or head office).
export const POST = staffRoute('My Tickets', async ({ req }) => unwrap(await raiseInternalTicketAction((await body(req)) as InternalTicketInput)))
