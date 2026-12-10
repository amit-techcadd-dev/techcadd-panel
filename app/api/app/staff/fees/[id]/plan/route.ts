import { setFeePlanAction } from '@/app/actions'
import type { FeePlanInput } from '@/modules/fees/service'
import { AppError, body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → a student's fees → Payment plan (setFeePlanAction: Fees → Plan; the course's limits are checked there).
// Body: { plan: { type, count, pattern, firstDue, lines? } } (money in paise)
export const POST = staffRoute<{ id: string }>(null, async ({ req, ctx, params }) => {
  if (!ctx.modules.includes('Fees') && !ctx.modules.includes('Registration')) throw new AppError(403, 'Your role does not open this page.', 'forbidden')
  const b = await body(req)
  return unwrap(await setFeePlanAction({ registrationId: params.id, plan: b.plan as FeePlanInput }))
})
