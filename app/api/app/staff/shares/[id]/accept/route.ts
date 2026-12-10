import { acceptShareAction } from '@/app/actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'
import { needPage, str } from '../../../transfers/access'

export const dynamic = 'force-dynamic'

// { batchId?, note? }: the host branch accepts (with a batch when this person also places students).
export const POST = staffRoute<{ id: string }>(null, async ({ req, ctx, params }) => {
  needPage(ctx, 'Shared Students', 'Student Requests')
  const b = await body(req)
  unwrap(await acceptShareAction(params.id, str(b.batchId) || null, str(b.note) || null))
})
