import { rejectCertificateAction } from '@/app/actions'
import { AppError, body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Reject a certificate request, with the reason (as in the panel). { reason }
export const POST = staffRoute<{ requestId: string }>(null, async ({ req, ctx: { modules }, params }) => {
  if (!modules.includes('Issue Certificate') && !modules.includes('Certificate Requests')) throw new AppError(403, 'Your role does not open this page.', 'forbidden')
  unwrap(await rejectCertificateAction(params.requestId, String((await body(req)).reason ?? '')))
})
