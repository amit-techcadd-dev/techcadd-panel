import { deleteRoleAction } from '@/app/actions'
import { unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Roles & Permissions → delete a role (deleteRoleAction): only a role made here (not built in), and only
// once nobody holds it.
export const DELETE = staffRoute<{ key: string }>('Roles & Permissions', async ({ params }) => unwrap(await deleteRoleAction(params.key)) ?? null)
