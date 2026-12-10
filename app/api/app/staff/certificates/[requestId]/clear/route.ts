import { clearCertificateFeesAction } from '@/app/actions'
import { unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Certificate Requests → Approve (fees clear): accounts' step, as in the panel.
export const POST = staffRoute<{ requestId: string }>('Certificate Requests', async ({ params }) => { unwrap(await clearCertificateFeesAction(params.requestId)) })
