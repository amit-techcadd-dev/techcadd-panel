'use client'
// The monthly salary as the payslip shows it: the total split into its parts, the deductions and how it is paid.
// Used by Add staff and by the employee's Salary tab.

export type SalaryKey = 'total' | 'basic' | 'hra' | 'conveyance' | 'fuel' | 'allowances' | 'pf' | 'esi' | 'profTax' | 'tds'
const EARN: [SalaryKey, string][] = [['basic', 'Basic'], ['hra', 'House rent allowance'], ['conveyance', 'Conveyance'], ['fuel', 'Fuel allowance'], ['allowances', 'Other allowances']]
const DEDUCT: [SalaryKey, string][] = [['pf', 'Employee PF'], ['esi', 'ESI'], ['profTax', 'Professional tax'], ['tds', 'Income tax']]

/** The monthly salary as the slip shows it: the total, split into its parts (Split: Basic 50%, HRA 20%, Conveyance 10%, the rest other allowances). */
export function SalaryParts({ pay, setPay, payMode, setPayMode }: { pay: Record<SalaryKey, string>; setPay: (p: Record<SalaryKey, string>) => void; payMode: string; setPayMode: (v: string) => void }) {
  const n = (k: SalaryKey) => Number(pay[k] || 0)
  const earn = EARN.reduce((a, [k]) => a + n(k), 0), cut = DEDUCT.reduce((a, [k]) => a + n(k), 0)
  const split = () => {
    const t = Math.round(n('total')); if (!t) return
    const basic = Math.round(t * 0.5), hra = Math.round(t * 0.2), conveyance = Math.round(t * 0.1)
    setPay({ ...pay, basic: String(basic), hra: String(hra), conveyance: String(conveyance), fuel: '0', allowances: String(t - basic - hra - conveyance) })
  }
  const box = (k: SalaryKey, l: string) => <label key={k}>{l}<input type="number" min={0} max={10000000} step={1} value={pay[k]} onChange={(e) => setPay({ ...pay, [k]: e.target.value })} placeholder="0" /></label>
  return (
    <fieldset className="form-grid" style={{ gridColumn: '1 / -1', border: '1px dashed var(--line, #e5e7eb)', borderRadius: 10, padding: '8px 12px', margin: 0 }}>
      <legend style={{ padding: '0 6px', fontWeight: 600 }}>Salary (a month, ₹)</legend>
      <label>Total salary<input type="number" min={0} max={10000000} step={1} value={pay.total} onChange={(e) => setPay({ ...pay, total: e.target.value })} placeholder="e.g. 25000" /></label>
      <div style={{ alignSelf: 'end' }}><button type="button" className="filter-button" disabled={!n('total')} onClick={split}>Split the total</button></div>
      {EARN.map(([k, l]) => box(k, l))}
      {DEDUCT.map(([k, l]) => box(k, l))}
      <label>Paid by<select value={payMode} onChange={(e) => setPayMode(e.target.value)}><option value="bank">Bank transfer</option><option value="cash">Cash</option><option value="upi">UPI</option><option value="cheque">Cheque</option></select></label>
      <p className="subheading" style={{ gridColumn: '1 / -1', margin: 0 }}>Earnings ₹{earn.toLocaleString('en-IN')}{pay.total && Math.round(n('total')) !== Math.round(earn) ? <strong className="text-red"> (total is ₹{n('total').toLocaleString('en-IN')})</strong> : ''} · deductions ₹{cut.toLocaleString('en-IN')} · in hand ₹{(earn - cut).toLocaleString('en-IN')}. Empty: set it later in Payroll → Salaries.</p>
    </fieldset>
  )
}

