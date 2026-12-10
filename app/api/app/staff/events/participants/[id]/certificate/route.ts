import { resendEventCertificateAction } from '@/app/event-actions'
import { unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → a participant's Resend / Issue & send (app/(panel)/events/[id]): issues the certificate when it is due
// but missing, and e-mails it again (resendEventCertificateAction). [id] is the participant's id.
export const POST = staffRoute<{ id: string }>('Seminars & Workshops', async ({ params }) => {
  unwrap(await resendEventCertificateAction(params.id))
  return null
})
