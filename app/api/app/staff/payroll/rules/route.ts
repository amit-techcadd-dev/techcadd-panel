import { savePayrollRulesAction } from '@/app/hr-payroll-actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Payroll → Payroll rules of the branch the app works in: { payDays: 'calendar' | 'fixed30', latesPerHalfDay }
// (savePayrollRulesAction, payroll:update: a day's pay is the salary ÷ the month's days or ÷ 30; every n late days cost
// half a day when the branch has no Late rules). A draft uses them once it is worked out again.
export const POST = staffRoute('Payroll', async ({ req, ctx: { actor } }) => {
  const b = await body(req)
  return unwrap(await savePayrollRulesAction({ branchId: actor.branchId, payDays: b.payDays === 'fixed30' ? 'fixed30' : 'calendar', latesPerHalfDay: Number(b.latesPerHalfDay) })) ?? null
})
