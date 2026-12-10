import { cancelInternshipAction } from '@/app/actions'
import { AppError, body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Cancel an internship, with the reason: { reason }
export const POST = staffRoute<{ id: string }>(null, async ({ req, ctx: { modules }, params }) => {
  if (!modules.includes('Internship Requests') && !modules.includes('Internship Complete')) throw new AppError(403, 'Your role does not open this page.', 'forbidden')
  unwrap(await cancelInternshipAction(params.id, String((await body(req)).reason ?? '')))
})
