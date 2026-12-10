import { declineShareAction } from '@/app/actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'
import { needPage, str } from '../../../transfers/access'

export const dynamic = 'force-dynamic'

// { reason }: the host turns the request down, or the home branch takes it back while it waits.
export const POST = staffRoute<{ id: string }>(null, async ({ req, ctx, params }) => {
  needPage(ctx, 'Shared Students', 'Student Requests')
  unwrap(await declineShareAction(params.id, str((await body(req)).reason)))
})
