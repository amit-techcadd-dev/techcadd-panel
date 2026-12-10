import { driveLinkAction } from '@/app/campus-actions'
import { unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Placement → Make registration link (driveLinkAction): the drive gets a student registration page.
export const POST = staffRoute<{ id: string }>('Campus Connect', async ({ params }) => {
  unwrap(await driveLinkAction(params.id))
  return null
})
