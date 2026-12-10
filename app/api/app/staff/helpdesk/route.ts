import { withTenant } from '@/lib/db/withTenant'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'
import { INTERNAL_CATEGORIES, listTickets, PRIORITIES, TICKET_CATEGORIES } from '@/modules/support/service'

export const dynamic = 'force-dynamic'

// Staff app, Help Desk (as app/(panel)/help-desk): every ticket of the branch (every branch for head office), students'
// questions and staff's internal tickets.
export const GET = staffRoute('Help Desk', async ({ ctx: { actor, isSuper } }) => {
  const tickets = await withTenant(actor, (tx) => listTickets(tx, actor, { scope: 'desk' }))
  return plain({
    tickets,
    categories: Object.fromEntries([...TICKET_CATEGORIES, ...INTERNAL_CATEGORIES].map((c) => [c.key, c.label])),
    priorities: PRIORITIES.map((p) => ({ ...p })),
    showBranch: isSuper && !actor.branchId, me: actor.userId,
  })
})
