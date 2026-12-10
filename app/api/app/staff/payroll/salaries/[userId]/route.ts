import { saveSalaryAction } from '@/app/hr-payroll-actions'
import type { SalaryInput } from '@/modules/hr/payroll'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

const PARTS = ['basic', 'hra', 'conveyance', 'fuel', 'allowances', 'pf', 'esi', 'profTax', 'tds'] as const

// Staff app → Payroll → Salaries → Set / edit an employee's monthly salary: { basic, hra, conveyance, fuel, allowances,
// pf, esi, profTax, tds (rupees), payMode: 'bank' | 'cash' | 'upi' | 'cheque' } (saveSalaryAction, payroll:update: the
// deductions may not be more than the salary; a core employee's salary is head office's).
export const POST = staffRoute<{ userId: string }>('Payroll', async ({ req, params }) => {
  const b = await body(req)
  const money = Object.fromEntries(PARTS.map((k) => [k, typeof b[k] === 'number' || typeof b[k] === 'string' ? b[k] : 0]))
  return unwrap(await saveSalaryAction({ ...money, userId: params.userId, payMode: b.payMode } as SalaryInput)) ?? null
})
