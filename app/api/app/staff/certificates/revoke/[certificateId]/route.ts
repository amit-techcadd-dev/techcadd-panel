import { revokeCertificateAction } from '@/app/actions'
import { AppError, body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Revoke an issued certificate (head office), with the reason. { reason }
export const POST = staffRoute<{ certificateId: string }>(null, async ({ req, ctx: { modules }, params }) => {
  if (!modules.includes('Issue Certificate') && !modules.includes('Certificate Requests')) throw new AppError(403, 'Your role does not open this page.', 'forbidden')
  unwrap(await revokeCertificateAction(params.certificateId, String((await body(req)).reason ?? '')))
})
