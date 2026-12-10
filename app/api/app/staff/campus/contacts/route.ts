import { createContactAction } from '@/app/campus-actions'
import type { ContactInput } from '@/modules/campus/service'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Campus Connect → Accounts → Make an account (createContactAction): collegeId, type (tpo|staff|hod|
// principal|coordinator|other), otherType, name, designation, department, phone, email. Returns { email, password }:
// the password is shown once.
export const POST = staffRoute('Campus Connect', async ({ req }) => {
  const b = await body(req)
  return unwrap(await createContactAction(b as ContactInput)) ?? null
})
