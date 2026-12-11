import { clearCertificateFeesAction } from '@/app/actions'
import { AppError, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Certificate Requests / Issue Certificate → Approve (fees clear): accounts' step, open on both pages as in the panel.
export const POST = staffRoute<{ requestId: string }>(null, async ({ ctx, params }) => {
  if (!ctx.modules.includes('Certificate Requests') && !ctx.modules.includes('Issue Certificate')) throw new AppError(403, 'Your role does not open this page.', 'forbidden')
  unwrap(await clearCertificateFeesAction(params.requestId))
})
