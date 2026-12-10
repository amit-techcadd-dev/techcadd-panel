import { setTicketPriorityAction } from '@/app/actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// { priority: urgent | high | normal | low }: changes the priority and moves its reply-by time (needs "Assign", Help desk).
export const POST = staffRoute<{ id: string }>('Help Desk', async ({ req, params }) => { unwrap(await setTicketPriorityAction(params.id, String((await body(req)).priority ?? ''))) })
