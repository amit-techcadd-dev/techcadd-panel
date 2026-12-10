import { preparePayrollAction } from '@/app/hr-payroll-actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Payroll → Prepare payroll / Work out again: { month: 'YYYY-MM', scope?: 'branch' | 'head' }
// (preparePayrollAction: "Work out payroll", payroll:create; a locked month is never touched, and each payslip keeps
// the bonus, deduction and note typed in). The branch is the one the app works in.
export const POST = staffRoute('Payroll', async ({ req, ctx: { actor } }) => {
  const b = await body(req)
  return unwrap(await preparePayrollAction({ month: String(b.month ?? ''), branchId: actor.branchId, scope: b.scope === 'head' ? 'head' : 'branch' })) ?? null
})
