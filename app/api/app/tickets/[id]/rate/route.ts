import { rateTicketAction } from '@/app/actions'
import { appRoute, body, unwrap } from '@/modules/portal/app-api'

export const dynamic = 'force-dynamic'

// { rating: 1-5, note? }: the student rates how their ticket was handled.
export const POST = appRoute<{ id: string }>(async ({ req, params }) => {
  const b = await body(req)
  unwrap(await rateTicketAction(params.id, Number(b.rating), typeof b.note === 'string' && b.note.trim() ? b.note : null))
})
