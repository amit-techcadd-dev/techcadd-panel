import { removeRecordAction } from '@/app/actions'
import { unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'
import { needPage } from '../access'

export const dynamic = 'force-dynamic'

// Deletes a transfer request that was not accepted (the delete button on Transfers / Student Requests; its own rule).
export const DELETE = staffRoute<{ id: string }>(null, async ({ ctx, params }) => {
  needPage(ctx, 'Transfers', 'Student Requests')
  unwrap(await removeRecordAction('transfer', params.id))
})
