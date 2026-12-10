import { saveCollegeAction } from '@/app/campus-actions'
import type { CollegeInput } from '@/modules/campus/service'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Campus Connect → Colleges → Add college (saveCollegeAction): name, website, address, city, state, pincode,
// university, accreditation, departments, coursesOffered, studentStrength, placementCoordinator, otherContacts,
// branchId, managerId. Returns the college's id.
export const POST = staffRoute('Campus Connect', async ({ req }) => {
  const b = await body(req)
  return { id: unwrap(await saveCollegeAction(null, b as CollegeInput & { branchId?: string | null; managerId?: string | null })) ?? null }
})
