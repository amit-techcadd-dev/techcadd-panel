import { approveCertificateAction } from '@/app/actions'
import { AppError, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Issue certificate (from either list, as on the panel's desk): the panel's own step, which also marks the
// course complete and tells the student. Returns the certificate number.
export const POST = staffRoute<{ requestId: string }>(null, async ({ ctx: { modules }, params }) => {
  if (!modules.includes('Issue Certificate') && !modules.includes('Certificate Requests')) throw new AppError(403, 'Your role does not open this page.', 'forbidden')
  return { certNo: unwrap(await approveCertificateAction(params.requestId)) ?? null }
})
