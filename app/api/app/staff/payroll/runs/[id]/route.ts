import { deletePayrollAction, lockPayrollAction, unlockPayrollAction } from '@/app/hr-payroll-actions'
import { AppError, body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Payroll → a month's payroll: { action: 'lock' } (lockPayrollAction, payroll:approve, only once the month
// is over: the payslips are released to everyone's My HR) or { action: 'unlock', reason } (unlockPayrollAction,
// payroll:cancel, the reason is kept in the log).
export const POST = staffRoute<{ id: string }>('Payroll', async ({ req, params }) => {
  const b = await body(req)
  if (b.action === 'lock') return unwrap(await lockPayrollAction(params.id)) ?? null
  if (b.action === 'unlock') return unwrap(await unlockPayrollAction(params.id, String(b.reason ?? ''))) ?? null
  throw new AppError(400, 'Say what to do: lock or unlock', 'bad_request')
})

// Staff app → Payroll → Delete draft (deletePayrollAction, payroll:create; a locked payroll is never deleted).
export const DELETE = staffRoute<{ id: string }>('Payroll', async ({ params }) => unwrap(await deletePayrollAction(params.id)) ?? null)
