import { resendLoginAction } from '@/app/actions'
import { unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Branches → Resend login to a team member who has not signed in yet (resendLoginAction). Returns
// [{ name, email, emailed, error, password }] — the password only when the mail failed, as the panel shows it.
export const POST = staffRoute<{ id: string; userId: string }>('Branches', async ({ params }) => plain(unwrap(await resendLoginAction(params.userId))))
