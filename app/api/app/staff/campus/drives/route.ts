import { saveDriveAction } from '@/app/campus-actions'
import type { DriveInput } from '@/modules/campus/service'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Campus Connect → Placement → New drive (saveDriveAction): collegeId ('' = every college), company, jobRole,
// qualification, eligibleBranches, batch, minScore, ctc, location, selectionProcess, description, deadline, driveDate,
// interviewSchedule, results, isPublished.
export const POST = staffRoute('Campus Connect', async ({ req }) => {
  const b = await body(req)
  unwrap(await saveDriveAction(null, b as DriveInput))
  return null
})
