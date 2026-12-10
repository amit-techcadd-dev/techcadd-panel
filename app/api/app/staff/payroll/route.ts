import { withTenant } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'
import { listSalaries, payrollMonth, type PayslipRow } from '@/modules/hr/payroll'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/
const n = (v: unknown) => Number(v ?? 0)

/** A payslip as the app lists it: who, the days that cost pay and the panel's own worked-out amounts (paise). */
const slipOf = (s: PayslipRow) => ({
  id: s.id, userId: s.userId, name: s.name, empCode: s.empCode, designation: s.designation, released: s.released,
  monthDays: s.monthDays, paidDays: n(s.paidDays), lopDays: n(s.lopDays), absentDays: n(s.absentDays), unpaidLeaveDays: n(s.unpaidLeaveDays),
  halfDays: s.halfDays, shortDays: s.shortDays, lateDays: s.lateDays, lateLopDays: n(s.lateLopDays), notEmployedDays: s.notEmployedDays, noCheckoutDays: s.noCheckoutDays,
  gross: s.gross, earned: s.earned, lopAmount: s.lopAmount, bonus: s.bonus, pf: s.pf, esi: s.esi, profTax: s.profTax, tds: s.tds,
  otherDeduction: s.otherDeduction, adjustNote: s.adjustNote, netPay: s.netPay,
})

// Staff app → Payroll (as app/(panel)/hr/payroll): one month's payroll of the branch the app works in - the run (not
// made, draft or locked), every payslip with the pay the panel worked out from attendance (payrollMonth), the totals,
// what is waiting before locking and who has no salary - and every employee's salary (listSalaries). ?month=YYYY-MM
// (this month by default, never a later one), ?scope=head (head office: the core employees' own payroll). Payroll is
// made branch by branch: head office with no branch picked gets needBranch. `can` follows the page's own ticks.
export const GET = staffRoute('Payroll', async ({ ctx: { actor, ok, isSuper }, url }) => {
  const sp = url.searchParams
  const today = todayIST()
  const qm = sp.get('month') ?? ''
  const month = MONTH.test(qm) && qm <= today.slice(0, 7) ? qm : today.slice(0, 7)
  const can = { update: ok('update', 'payroll'), create: ok('create', 'payroll'), approve: ok('approve', 'payroll'), cancel: ok('cancel', 'payroll'), export: ok('export', 'payroll') }
  if (!actor.branchId) return { needBranch: true, month, today, isSuper, can }
  const scope = isSuper && sp.get('scope') === 'head' ? 'head' : 'branch'
  const d = await withTenant(actor, async (tx) => ({ m: await payrollMonth(tx, actor, { month, scope }), salaries: await listSalaries(tx, actor, { scope }) }))
  const { m } = d
  return plain({
    needBranch: false, isSuper, can,
    month: m.month, today: m.today, scope: m.scope, branchId: m.branchId, ended: m.ended,
    rules: { payDays: m.rules.payDays, latesPerHalfDay: m.rules.latesPerHalfDay, lateRules: m.rules.lateRules.length },
    run: m.run, totals: m.totals, noSalary: m.noSalary, waiting: m.waiting,
    slips: m.slips.map(slipOf),
    salaries: d.salaries,
  })
})
