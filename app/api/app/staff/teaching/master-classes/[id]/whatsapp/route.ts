import { sendMasterClassWhatsAppAction } from '@/app/master-class-actions'
import { unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Sends the WhatsApp invitation to the students the class is for who have not booked yet: { queued, already, off }.
export const POST = staffRoute<{ id: string }>('Master Classes', async ({ params }) => plain(unwrap(await sendMasterClassWhatsAppAction(params.id)) ?? null))
