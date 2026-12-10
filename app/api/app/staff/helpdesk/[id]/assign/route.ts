import { assignTicketAction } from '@/app/actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// { userId | null }: gives the ticket to a staff member of its branch, or takes it back (needs "Assign", Help desk).
export const POST = staffRoute<{ id: string }>('Help Desk', async ({ req, params }) => {
  const u = (await body(req)).userId
  unwrap(await assignTicketAction(params.id, typeof u === 'string' && u ? u : null))
})
