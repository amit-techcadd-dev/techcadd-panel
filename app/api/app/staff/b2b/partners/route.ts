import { createPartnerAction } from '@/app/b2b-actions'
import type { PartnerInput } from '@/modules/b2b/service'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → B2B Partners → Onboard a partner (createPartnerAction): businessName, contactPerson, phone, email (their
// login), address, city, state, gstNo, notes, commissionPct ('' = the default). Returns { id, email, password }: the
// password is shown once.
export const POST = staffRoute('B2B Partners', async ({ req }) => {
  const b = await body(req)
  return unwrap(await createPartnerAction(b as PartnerInput)) ?? null
})
