import { cancelTransferAction } from '@/app/actions'
import { unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// The branch the student leaves takes its request back while it waits.
export const POST = staffRoute<{ id: string }>('Transfers', async ({ params }) => { unwrap(await cancelTransferAction(params.id)) })
