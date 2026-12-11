import { requestPrintingAction } from '@/app/actions'
import { AppError, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → "Request printing" on an issued certificate: it goes to Print Certificates (and is locked).
export const POST = staffRoute<{ certificateId: string }>(null, async ({ ctx: { modules }, params }) => {
  if (!modules.includes('Issue Certificate') && !modules.includes('Certificate Requests')) throw new AppError(403, 'Your role does not open this page.', 'forbidden')
  unwrap(await requestPrintingAction(params.certificateId))
})
