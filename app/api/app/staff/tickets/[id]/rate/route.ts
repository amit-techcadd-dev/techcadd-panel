import { rateTicketAction } from '@/app/actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// { rating: 1-5, note? }: whoever raised the ticket rates the help, once it is answered.
export const POST = staffRoute<{ id: string }>('My Tickets', async ({ req, params }) => {
  const b = await body(req)
  unwrap(await rateTicketAction(params.id, Number(b.rating), typeof b.note === 'string' && b.note.trim() ? b.note : null))
})
