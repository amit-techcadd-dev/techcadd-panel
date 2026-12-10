import { rejectTransferAction } from '@/app/actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'
import { needPage, str } from '../../access'

export const dynamic = 'force-dynamic'

// { note }: the branch the student would move to turns it down, saying why.
export const POST = staffRoute<{ id: string }>(null, async ({ req, ctx, params }) => {
  needPage(ctx, 'Transfers', 'Student Requests')
  unwrap(await rejectTransferAction(params.id, str((await body(req)).note)))
})
