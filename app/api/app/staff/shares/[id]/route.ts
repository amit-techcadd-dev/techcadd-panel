import { removeRecordAction } from '@/app/actions'
import { unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'
import { needPage } from '../../transfers/access'

export const dynamic = 'force-dynamic'

// Deletes a class request that is not running (the delete button on Class Requests / Student Requests; its own rule).
export const DELETE = staffRoute<{ id: string }>(null, async ({ ctx, params }) => {
  needPage(ctx, 'Shared Students', 'Student Requests')
  unwrap(await removeRecordAction('share', params.id))
})
