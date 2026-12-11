import { requestCertificateAction } from '@/app/actions'
import { AppError, body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Certificate Requests / Issue Certificate → Request certificate (and "Issue again" on a revoked one): the
// panel's own step, open on both pages as in the panel. Returns what still blocks it, if anything.
export const POST = staffRoute(null, async ({ ctx, req }) => {
  if (!ctx.modules.includes('Certificate Requests') && !ctx.modules.includes('Issue Certificate')) throw new AppError(403, 'Your role does not open this page.', 'forbidden')
  return unwrap(await requestCertificateAction(String((await body(req)).registrationId ?? ''))) ?? []
})
