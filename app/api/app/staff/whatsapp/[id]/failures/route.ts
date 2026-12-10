import { broadcastFailuresAction } from '@/app/actions'
import { unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Bulk WhatsApp → a send's "Why": the messages that failed or were skipped, with the reason (the first 200,
// broadcastFailuresAction as the panel's button).
export const GET = staffRoute<{ id: string }>('Bulk WhatsApp', async ({ params }) => plain(unwrap(await broadcastFailuresAction(params.id)) ?? []))
