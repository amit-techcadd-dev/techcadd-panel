import { masterClassSeatsAction } from '@/app/master-class-actions'
import { unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// The students interested (who booked a seat): a branch sees its own; phone numbers with "See personal details".
export const GET = staffRoute<{ id: string }>('Master Classes', async ({ params }) => plain(unwrap(await masterClassSeatsAction(params.id)) ?? []))
