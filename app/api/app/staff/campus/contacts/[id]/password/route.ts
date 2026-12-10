import { resetContactPasswordAction } from '@/app/campus-actions'
import { unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Accounts → New password for a college login (resetContactPasswordAction). Returns { email, password }.
export const POST = staffRoute<{ id: string }>('Campus Connect', async ({ params }) => {
  return unwrap(await resetContactPasswordAction(params.id)) ?? null
})
