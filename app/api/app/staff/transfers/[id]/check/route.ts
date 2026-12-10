import { transferPersonCheckAction } from '@/app/actions'
import { unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'
import { needPage } from '../../access'

export const dynamic = 'force-dynamic'

// Before accepting: is the student already on a record in this branch (same mobile), and is it really them?
export const GET = staffRoute<{ id: string }>(null, async ({ ctx, params }) => {
  needPage(ctx, 'Transfers', 'Student Requests')
  return unwrap(await transferPersonCheckAction(params.id)) ?? null
})
