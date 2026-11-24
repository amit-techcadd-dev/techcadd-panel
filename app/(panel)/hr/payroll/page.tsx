export const dynamic = 'force-dynamic'
import { HrPayrollPanel } from '@/components/hr-payroll'
import { withTenant } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'
import { requirePage } from '@/lib/panel/base'
import { listSalaries, payrollMonth } from '@/modules/hr/payroll'

// Payroll (HR): a month's payroll of the branch the page is on (head office: the branch picked in the sidebar) and
// every employee's salary. Month and tab live in the address.
export default async function Page({ searchParams }: { searchParams: Promise<{ month?: string; tab?: string; scope?: string }> }) {
  const { actor, ok, isSuper } = await requirePage('Payroll')
  const sp = await searchParams
  const today = todayIST()
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month ?? '') && sp.month! <= today.slice(0, 7) ? sp.month! : today.slice(0, 7)
  if (!actor.branchId) {
    return (
      <section className="page-container col-page">
        <div className="page-heading"><div><p className="eyebrow">HR / Payroll</p><h1>Payroll</h1><p className="subheading">Payroll is made branch by branch: pick a branch in the sidebar first.</p></div></div>
      </section>
    )
  }
  // head office also runs the payroll of the employees it took under itself (a payroll of their own)
  const scope = isSuper && sp.scope === 'head' ? 'head' : 'branch'
  const d = await withTenant(actor, async (tx) => ({ m: await payrollMonth(tx, actor, { month, scope }), salaries: await listSalaries(tx, actor, { scope }) }))
  return <HrPayrollPanel {...d} isSuper={isSuper} tab={sp.tab === 'salaries' ? 'salaries' : 'payroll'}
    can={{ update: ok('update', 'payroll'), create: ok('create', 'payroll'), approve: ok('approve', 'payroll'), cancel: ok('cancel', 'payroll'), export: ok('export', 'payroll') }} />
}
