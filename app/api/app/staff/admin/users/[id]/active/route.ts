import { setUserActiveAction } from '@/app/actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Users & Staff → switch a login off or back on: { active: boolean } (setUserActiveAction: "Activate /
// deactivate", never oneself; a branch only its own logins, never a fellow manager's).
export const POST = staffRoute<{ id: string }>('Users & Staff', async ({ req, params }) => {
  const b = await body(req)
  return unwrap(await setUserActiveAction(params.id, b.active === true)) ?? null
})
