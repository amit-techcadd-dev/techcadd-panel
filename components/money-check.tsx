'use client'
// Administration / Money Check: the nightly reconciliation's mismatches, each with where it is (branch, student,
// receipt, amount, day), what the check means and what to do about it. Read-only: nothing here changes money.
import { useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { CheckCircle2, Download, ExternalLink, RefreshCw, ShieldX } from 'lucide-react'
import type { MoneyCheck } from '@/modules/ops/money-check'
import type { Problem } from '@/modules/ops/reconcile'

/** What each check means, and what to do when it fails. */
const CHECKS: Record<string, { title: string; means: string; fix: string }> = {
  'payments = ledger': {
    title: 'Branch payments ≠ ledger',
    means: 'The total of the branch’s payments does not equal the payment rows in its fee ledger.',
    fix: 'Usually caused by one of the payment-level problems below; fix those and this one goes away.',
  },
  'payment has no matching ledger row': {
    title: 'Payment without its ledger row',
    means: 'A payment was saved but its fee-ledger row is missing, or has a different amount.',
    fix: 'Open the student’s fees and compare the payment with the ledger. Needs a database correction by the developer.',
  },
  'payment has no receipt': {
    title: 'Payment without a receipt',
    means: 'A payment has no receipt number. Often a payment brought in from the old system.',
    fix: 'Check the payment on the student’s fees page; the developer can issue the missing receipt.',
  },
  'reversed payment has no matching refund ledger row': {
    title: 'Reversal without a refund row',
    means: 'A payment was reversed but the matching refund row is not in the fee ledger.',
    fix: 'Needs a database correction by the developer.',
  },
  'ledger payment row has no payment': {
    title: 'Ledger row without a payment',
    means: 'The fee ledger shows money received, but there is no payment record behind it.',
    fix: 'Check the student’s fees; the developer removes or completes the stray row.',
  },
  'receipt numbers gapless': {
    title: 'Gaps in receipt numbers',
    means: 'Receipt numbers of a financial year skip numbers, or the counter does not match the last receipt.',
    fix: 'See which numbers are missing. A gap usually comes from a payment deleted or imported outside the panel.',
  },
  'total fee = charges less discounts': {
    title: 'Total fee ≠ charges less discounts',
    means: 'The student’s total fee does not equal the fee charged in the ledger less the discounts given.',
    fix: 'Open the student’s fees and check the fee plan and discounts. Often old-system imports or a fee edited by hand.',
  },
  'no overpayment': {
    title: 'Paid more than the fee',
    means: 'The student has paid more than their total fee (negative balance).',
    fix: 'Check whether the fee is too low or a payment was entered twice; refund or correct the fee.',
  },
}
const info = (c: string) => CHECKS[c] ?? { title: c, means: '', fix: '' }
const rupees = (p: number) => `₹${(p / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' })
const day = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })

function csv(rows: Problem[]) {
  const q = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
  const head = ['Branch', 'Problem', 'Reg. no', 'Student', 'Receipt', 'Amount (Rs)', 'Date', 'Details']
  const body = rows.map((r) => [r.branch, info(r.check).title, r.regNo, r.student, r.receiptNo, r.amount != null ? (r.amount / 100).toFixed(2) : '', r.date, r.detail].map(q).join(','))
  const blob = new Blob([[head.join(','), ...body].join('\n')], { type: 'text/csv' })
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `money-check-${new Date().toISOString().slice(0, 10)}.csv`; a.click()
}

export function MoneyCheckPanel({ data }: { data: MoneyCheck }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [check, setCheck] = useState<string>('')
  const [branch, setBranch] = useState('')
  const [q, setQ] = useState('')
  const counts = useMemo(() => {
    const m = new Map<string, number>()
    for (const p of data.problems) m.set(p.check, (m.get(p.check) ?? 0) + 1)
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  }, [data.problems])
  const branches = useMemo(() => [...new Set(data.problems.map((p) => p.branch))].sort(), [data.problems])
  const shown = data.problems.filter((p) => (!check || p.check === check) && (!branch || p.branch === branch)
    && (!q.trim() || `${p.regNo ?? ''} ${p.student ?? ''} ${p.receiptNo ?? ''} ${p.detail}`.toLowerCase().includes(q.trim().toLowerCase())))
  const picked = check ? info(check) : null
  return (
    <section className="page-container mc">
      <div className="page-heading">
        <div><p className="eyebrow">Administration / Money Check</p><h1>Money Check</h1>
          <p className="subheading">Where payments, receipts and the fee ledger do not agree. Checked just now on {data.branches} branches and {data.payments.toLocaleString('en-IN')} payments. Nothing here changes any money.</p></div>
        <div className="mc-actions">
          <button type="button" className="filter-button" disabled={pending} onClick={() => start(() => router.refresh())}><RefreshCw size={14} /> {pending ? 'Checking…' : 'Check again'}</button>
          {data.problems.length > 0 && <button type="button" className="filter-button" onClick={() => csv(shown)}><Download size={14} /> Download CSV</button>}
        </div>
      </div>

      <div className="mc-runs">
        <span>Checked now: <strong>{when(data.checkedAt)}</strong> · {data.problems.length ? <b className="bad">{data.problems.length} mismatch{data.problems.length === 1 ? '' : 'es'}</b> : <b className="good">all clear</b>}</span>
        {data.lastRun && <span>Last nightly run: <strong>{when(data.lastRun.at)}</strong> · {data.lastRun.ok ? 'all clear' : `${data.lastRun.problems ?? '?'} mismatch${data.lastRun.problems === 1 ? '' : 'es'}`}</span>}
      </div>

      {!data.problems.length ? (
        <div className="panel mc-clear"><CheckCircle2 size={34} /><p>Every branch’s payments, receipts and fee ledger agree. Nothing to fix.</p></div>
      ) : (
        <>
          <div className="mc-cards">
            <button type="button" className={!check ? 'on' : ''} onClick={() => setCheck('')}><strong>{data.problems.length}</strong><span>All problems</span></button>
            {counts.map(([c, n]) => (
              <button key={c} type="button" className={check === c ? 'on' : ''} onClick={() => setCheck(check === c ? '' : c)}><strong>{n}</strong><span>{info(c).title}</span></button>
            ))}
          </div>
          {picked && (picked.means || picked.fix) && (
            <div className="panel mc-explain"><ShieldX size={18} /><div><strong>{picked.title}</strong><p>{picked.means}</p><p><b>What to do:</b> {picked.fix}</p></div></div>
          )}
          <div className="panel mc-list">
            <div className="mc-filters">
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find reg. no, student, receipt…" aria-label="Search the problems" />
              {branches.length > 1 && <select value={branch} onChange={(e) => setBranch(e.target.value)} aria-label="Branch"><option value="">All branches</option>{branches.map((b) => <option key={b}>{b}</option>)}</select>}
              <small>{shown.length} shown</small>
            </div>
            <div className="table-scroll"><table>
              <thead><tr><th>Branch</th><th>Problem</th><th>Student</th><th>Receipt</th><th>Amount</th><th>Date</th><th>Details</th><th /></tr></thead>
              <tbody>{shown.map((p, i) => (
                <tr key={i}>
                  <td data-label="Branch"><strong>{p.branch}</strong></td>
                  <td data-label="Problem"><span className="mc-tag">{info(p.check).title}</span></td>
                  <td data-label="Student">{p.regNo ? <><strong>{p.student || '—'}</strong><small>{p.regNo}</small></> : '—'}</td>
                  <td data-label="Receipt">{p.receiptNo ?? '—'}</td>
                  <td data-label="Amount" className="mc-amt">{p.amount != null ? rupees(p.amount) : '—'}</td>
                  <td data-label="Date">{p.date ? day(p.date) : '—'}</td>
                  <td data-label="Details" className="mc-detail">{p.detail}</td>
                  <td>{p.registrationId && <a className="filter-button" href={`/fees/${p.registrationId}`} target="_blank" rel="noreferrer"><ExternalLink size={13} /> Fees</a>}</td>
                </tr>
              ))}
              {!shown.length && <tr><td colSpan={8} style={{ textAlign: 'center', padding: 24 }}>No problem matches.</td></tr>}</tbody>
            </table></div>
          </div>
        </>
      )}
    </section>
  )
}
