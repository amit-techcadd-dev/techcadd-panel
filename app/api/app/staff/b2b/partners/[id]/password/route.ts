import { resetPartnerPasswordAction } from '@/app/b2b-actions'
import { unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Edit a partner → New password (resetPartnerPasswordAction). Returns { email, password }, shown once.
export const POST = staffRoute<{ id: string }>('B2B Partners', async ({ params }) => {
  return unwrap(await resetPartnerPasswordAction(params.id)) ?? null
})
