import { adjustPayslipAction } from '@/app/hr-payroll-actions'
import { withSystem, withTenant } from '@/lib/db/withTenant'
import { payslipPdf } from '@/lib/payslip-pdf'
import { getPayslip, payslipArt } from '@/modules/hr/payroll'
import { AppError, body, fileResponse, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Payroll → a payslip's PDF, made exactly as /payslips/<id>/pdf makes it (getPayslip: anyone's of the
// branch with "See payroll"; then the letterhead and stamp it prints on, read on the server's own connection).
export const GET = staffRoute<{ id: string }>('Payroll', async ({ ctx: { actor }, params }) => {
  const s = await withTenant(actor, (tx) => getPayslip(tx, actor, params.id)).catch(() => null)
  if (!s) throw new AppError(404, 'Payslip not found')
  const art = await withSystem((sys) => payslipArt(sys, s.branchId))
  const pdf = await payslipPdf(s, art)
  return fileResponse({ data: pdf, mime: 'application/pdf', fileName: `salary-slip_${s.empCode}_${s.month}.pdf`.replace(/[^\w.-]/g, '_') })
})

// Staff app → Payroll → Bonus / deduction on one payslip of a draft: { bonus, otherDeduction (rupees), note }
// (adjustPayslipAction, payroll:create: a note is needed with any amount, and the net pay may not go below nothing).
export const POST = staffRoute<{ id: string }>('Payroll', async ({ req, params }) => {
  const b = await body(req)
  const amount = (v: unknown) => (typeof v === 'number' || typeof v === 'string' ? v : 0)
  return unwrap(await adjustPayslipAction({ id: params.id, bonus: amount(b.bonus), otherDeduction: amount(b.otherDeduction), note: typeof b.note === 'string' ? b.note : null })) ?? null
})
