import { deleteNoticeAction } from '@/app/campus-actions'
import { unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Notices → remove a notice (deleteNoticeAction).
export const DELETE = staffRoute<{ id: string }>('Campus Connect', async ({ params }) => {
  unwrap(await deleteNoticeAction(params.id))
  return null
})
