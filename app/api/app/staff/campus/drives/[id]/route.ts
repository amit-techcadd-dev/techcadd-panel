import { saveDriveAction } from '@/app/campus-actions'
import type { DriveInput } from '@/modules/campus/service'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Placement → Edit a drive (saveDriveAction with its id): the fields of POST /campus/drives.
export const PATCH = staffRoute<{ id: string }>('Campus Connect', async ({ req, params }) => {
  const b = await body(req)
  unwrap(await saveDriveAction(params.id, b as DriveInput))
  return null
})
