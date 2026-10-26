import { closeTicketAction } from '@/app/actions'
import { appRoute, unwrap } from '@/modules/portal/app-api'

export const dynamic = 'force-dynamic'

// The student closes their ticket.
export const POST = appRoute<{ id: string }>(async ({ params }) => { unwrap(await closeTicketAction(params.id)) })
