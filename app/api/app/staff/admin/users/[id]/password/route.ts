import { resetUserPasswordAction } from '@/app/actions'
import { unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Users & Staff → a new temporary password (resetUserPasswordAction: "Reset password"; they choose their
// own at the next sign-in). Returns { email, tempPassword }, shown once, as the panel does.
export const POST = staffRoute<{ id: string }>('Users & Staff', async ({ params }) => unwrap(await resetUserPasswordAction(params.id)))
