import { activateBranchAction } from '@/app/actions'
import { unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Branches → Activate branch & send logins (activateBranchAction): the branch opens and every login not yet
// used is e-mailed. Returns [{ name, email, emailed, error, password }] — the password only for a mail that failed, to
// hand over in person, as the panel shows it.
export const POST = staffRoute<{ id: string }>('Branches', async ({ params }) => plain(unwrap(await activateBranchAction(params.id))))
