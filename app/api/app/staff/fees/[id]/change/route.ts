import { changeTotalFeeAction, requestFeeChangeAction } from '@/app/actions'
import type { FeePlanInput } from '@/modules/fees/service'
import { AppError, body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → change a student's total fees (a discount or a rise), as the panel does it: admissions asks accounts
// (requestFeeChangeAction: Fees → Request change; it may also ask for another payment plan), accounts changes it
// (changeTotalFeeAction: Fees → Edit). Body: { newTotal (paise), reason, plan?, direct? (true: accounts changes it now) }
export const POST = staffRoute<{ id: string }>(null, async ({ req, ctx, params }) => {
  if (!ctx.modules.includes('Fees') && !ctx.modules.includes('Registration')) throw new AppError(403, 'Your role does not open this page.', 'forbidden')
  const b = await body(req)
  const input = { registrationId: params.id, newTotal: Number(b.newTotal), reason: String(b.reason ?? ''), plan: (b.plan ?? null) as FeePlanInput | null }
  if (b.direct === true) { unwrap(await changeTotalFeeAction(input)); return { changed: true } }
  unwrap(await requestFeeChangeAction(input))
  return { requested: true }
})
