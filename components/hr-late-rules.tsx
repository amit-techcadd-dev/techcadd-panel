'use client'
// HR → Late Rules: the branch's late deduction rules on a page of their own (head office picks the branch).
import { usePathname } from 'next/navigation'
import { LateRulesForm } from '@/components/hr-payroll'
import { useNavRouter } from '@/components/nav-progress'
import { useNotify } from '@/components/panel-shell'
import type { LateRule } from '@/modules/hr/payroll'

export function LateRulesPage({ branchId, isSuper, branches, rules, people }: {
  branchId: string; isSuper: boolean; branches: { id: string; name: string }[]; rules: LateRule[]; people: { userId: string; name: string; empCode: string }[]
}) {
  const router = useNavRouter()
  const path = usePathname()
  const notify = useNotify()
  return (
    <section className="page-container col-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Administration / Late Rules</p>
          <h1>Late rules</h1>
          <p className="subheading">What being late costs: for each range of minutes late (after the grace minutes), whether pay is cut and how much - half a day, a full day, some minutes’ pay (e.g. late 3 minutes → 15 minutes cut) or the minutes late. For everyone of the branch, or the employees picked. Payslips follow them when the month is worked out.</p>
        </div>
        {isSuper && <div className="row-actions"><label className="filter-button" style={{ gap: 6 }}>Branch<select value={branchId} onChange={(e) => router.push(`${path}?branch=${e.target.value}`)} style={{ border: 0, background: 'transparent' }}>
          {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label></div>}
      </div>
      {branchId ? <LateRulesForm key={branchId} inline branchId={branchId} rules={rules} people={people} onClose={() => {}} onSaved={() => { notify('Late rules saved'); router.refresh() }} />
        : <div className="panel" style={{ padding: 20 }}>Pick a branch.</div>}
    </section>
  )
}
