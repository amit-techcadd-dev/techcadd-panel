'use client'
// One student's fees on a page of its own: what is charged, paid and still due, the installments, receipts and
// history, and everything that can be done about them. Accounts changes the fees here; admissions sends a request.
import { useState, useTransition } from 'react'
import { ArrowLeft, CalendarRange, CircleDollarSign, FilePenLine, IdCard, Percent, Send } from 'lucide-react'
import { decideFeeChangeAction, requestFeeChangeAction } from '@/app/actions'
import { FeePlanEditor, newPlanState, planPayload, planStateProblem, type PlanState } from '@/components/fee-plan-editor'
import { DiscountForm, PaymentForm, PlanForm, TotalForm } from '@/components/fees-panel'
import { MIN_FIRST_PAYMENT, planLabel } from '@/modules/fees/plan'
import type { StudentFees } from '@/modules/fees/service'

const inr = (paise: number | null) => (paise == null ? '—' : '₹' + (paise / 100).toLocaleString('en-IN'))
const fmt = (d: string | null) => (d ? new Date(d.length === 10 ? `${d}T00:00:00` : d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—')
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10)
const LEDGER: Record<string, string> = { charge: 'Fee charged', discount: 'Discount', payment: 'Payment', refund: 'Refund', adjustment: 'Adjustment' }
const REQ: Record<string, [string, string]> = { pending: ['Waiting with accounts', 'status-amber'], approved: ['Approved', 'status-green'], rejected: ['Rejected', 'status-red'] }
const REG: Record<string, string> = { active: 'Active', on_hold: 'On hold', discontinued: 'Discontinued', completed: 'Completed' }

export function StudentFeesPage({ d, paymentModes, canCollect, canDiscount, canRequest, backHref, notify }: {
  d: StudentFees
  paymentModes: { id: string; value: string }[]
  /** Accounts: takes payments, changes the total and the plan, decides requests. */
  canCollect: boolean
  canDiscount: boolean
  /** Admissions: may ask accounts for a change. */
  canRequest: boolean
  backHref: string
  notify: (m: string) => void
}) {
  const r = d.row
  const total = r.charged - r.discounted
  const [open, setOpen] = useState<'pay' | 'plan' | 'total' | 'discount' | null>(null)
  const pending = d.requests.find((q) => q.status === 'pending')
  const inactive = r.status === 'active' && total - r.balance < MIN_FIRST_PAYMENT
  const done = (m: string) => { setOpen(null); notify(m) }

  return (
    <section className="page-container fee-page">
      <a className="fee-back" href={backHref}><ArrowLeft size={15} /> Back</a>
      <div className="page-heading">
        <div>
          <p className="eyebrow">Fees / {r.regNo}</p>
          <h1>{r.name}</h1>
          <p className="subheading">{r.course} · {d.branch} · registered {fmt(d.enrollmentDate)} · {r.phone}</p>
        </div>
        <div className="heading-actions">
          <span className={`status-badge ${inactive ? 'status-slate' : r.status === 'active' ? 'status-green' : 'status-amber'}`}><span className="status-dot" />{inactive ? 'Inactive (no fee yet)' : REG[r.status] ?? r.status}</span>
          <a className="button secondary" href={`/registrations/${r.registrationId}/id-card`} target="_blank" rel="noreferrer"><IdCard size={16} /> ID card</a>
        </div>
      </div>

      <div className="table-summary">
        <div><strong>{inr(total)}</strong><span>Total fees{r.discounted > 0 ? ` (after ${inr(r.discounted)} off)` : ''}</span></div>
        <div><strong className="text-green">{inr(r.paid)}</strong><span>Paid</span></div>
        <div><strong className={r.balance > 0 ? 'text-amber' : 'text-green'}>{r.balance > 0 ? inr(r.balance) : 'Cleared'}</strong><span>Balance</span></div>
        <div><strong className={r.daysOverdue > 0 ? 'text-red' : ''}>{r.nextDue ? inr(r.nextDueAmount ?? 0) : '—'}</strong><span>{r.nextDue ? `Next due ${fmt(r.nextDue)}${r.daysOverdue > 0 ? ` · ${r.daysOverdue}d overdue` : ''}` : 'Nothing scheduled'}</span></div>
      </div>
      {inactive && <p className="fee-note">This student is not active yet. They become active once at least {inr(MIN_FIRST_PAYMENT)} of the fee is received.</p>}

      {(canCollect || canDiscount) && (
        <div className="panel fee-actions">
          <div className="panel-header"><div><h2>Update fees</h2><span>Accounts only. Every change is kept in the history below.</span></div></div>
          <div className="fee-action-row">
            {canCollect && <button className="button primary" disabled={r.balance <= 0} onClick={() => setOpen('pay')}><CircleDollarSign size={16} /> Record payment</button>}
            {canCollect && <button className="button secondary" disabled={r.balance <= 0} onClick={() => setOpen('plan')}><CalendarRange size={16} /> Payment plan / installments</button>}
            {canCollect && <button className="button secondary" onClick={() => setOpen('total')}><FilePenLine size={16} /> Change total fees</button>}
            {canDiscount && <button className="button secondary" disabled={r.balance <= 0} onClick={() => setOpen('discount')}><Percent size={16} /> Discount</button>}
          </div>
        </div>
      )}

      {pending && <PendingRequest q={pending} total={total} canDecide={canCollect} notify={notify} />}
      {!canCollect && canRequest && !pending && <RequestForm d={d} notify={notify} />}

      <div className="fee-grid">
        <div className="panel">
          <div className="panel-header"><div><h2>Fee details</h2><span>How the fee was arrived at.</span></div></div>
          <dl className="detail-list">
            <div><dt>Total fees (before offer)</dt><dd>{inr(d.listFee)}</dd></div>
            <div><dt>Discount given</dt><dd>{d.listFee != null && d.listFee > d.totalFee ? inr(d.listFee - d.totalFee) : 'None'}</dd></div>
            <div><dt>Fees to pay</dt><dd>{inr(d.totalFee)}</dd></div>
            <div><dt>of which GST</dt><dd>{d.gstAmount != null ? inr(d.gstAmount) : '—'}</dd></div>
            <div><dt>Payment plan</dt><dd>{planLabel(r.plan)}</dd></div>
            <div><dt>Installments to come</dt><dd>{r.scheduled}</dd></div>
          </dl>
        </div>
        <div className="panel">
          <div className="panel-header"><div><h2>Installments</h2><span>{r.plan ? planLabel(r.plan) : 'No plan set: the next installment is asked for with each payment.'}</span></div></div>
          {d.installments.length ? (
            <ol className="plan-lines">{d.installments.map((i, k) => (
              <li className={`plan-line ${i.status}`} key={i.id}><i>{k + 1}</i><span>{i.status === 'paid' ? 'Paid' : i.dueDate < today() ? 'Overdue' : 'To pay'}</span><span>{fmt(i.dueDate)}</span><strong>{inr(i.amount)}</strong></li>
            ))}</ol>
          ) : <p className="section-hint" style={{ margin: 0 }}>No installments yet.</p>}
        </div>
      </div>

      <div className="panel table-panel">
        <div className="panel-header"><div><h2>Receipts</h2><span>Payments received from this student.</span></div></div>
        <div className="table-scroll"><table style={{ minWidth: 0 }}>
          <thead><tr><th>Receipt</th><th>Date</th><th>Mode</th><th>Reference</th><th style={{ textAlign: 'right' }}>Amount</th><th /></tr></thead>
          <tbody>
            {d.receipts.map((x) => <tr key={x.receiptNo}><td><strong className="id-text">{x.receiptNo}</strong></td><td>{fmt(x.paidAt)}</td><td>{x.mode}</td><td>{x.txnRef ?? '—'}</td><td style={{ textAlign: 'right' }}>{inr(x.amount)}</td><td style={{ textAlign: 'right' }}><a className="filter-button" href={`/receipts/${encodeURIComponent(x.receiptNo)}`} target="_blank" rel="noreferrer">Print</a></td></tr>)}
            {!d.receipts.length && <tr><td colSpan={6} style={{ padding: 18, color: '#8b98aa' }}>No payment received yet.</td></tr>}
          </tbody>
        </table></div>
      </div>

      <div className="fee-grid">
        <div className="panel table-panel">
          <div className="panel-header"><div><h2>Fee history</h2><span>Every entry that changed what is owed.</span></div></div>
          <div className="table-scroll"><table style={{ minWidth: 0 }}>
            <thead><tr><th>Date</th><th>Entry</th><th>Note</th><th>By</th><th style={{ textAlign: 'right' }}>Amount</th></tr></thead>
            <tbody>{d.ledger.map((l, k) => <tr key={k}><td>{fmt(l.at)}</td><td>{LEDGER[l.type] ?? l.type}</td><td style={{ maxWidth: 240 }}>{l.note ?? '—'}</td><td>{l.by ?? '—'}</td><td style={{ textAlign: 'right' }} className={l.amount < 0 ? 'text-green' : ''}>{l.amount < 0 ? `− ${inr(-l.amount)}` : inr(l.amount)}</td></tr>)}</tbody>
          </table></div>
        </div>
        <div className="panel table-panel">
          <div className="panel-header"><div><h2>Fee update requests</h2><span>What admissions asked accounts to change.</span></div></div>
          <div className="table-scroll"><table style={{ minWidth: 0 }}>
            <thead><tr><th>Asked</th><th>Change</th><th>Reason</th><th>Result</th></tr></thead>
            <tbody>
              {d.requests.map((q) => (
                <tr key={q.id}>
                  <td>{fmt(q.requestedAt)}<small>{q.requestedBy ?? '—'}</small></td>
                  <td>{q.newTotal !== q.currentTotal ? <>{inr(q.currentTotal)} → <strong>{inr(q.newTotal)}</strong></> : 'Same total'}{q.plan && <small>Plan: {planLabel(q.plan)}</small>}</td>
                  <td style={{ maxWidth: 220 }}>{q.reason}</td>
                  <td><span className={`status-badge ${REQ[q.status]?.[1] ?? 'status-slate'}`}>{REQ[q.status]?.[0] ?? q.status}</span>{q.decidedBy && <small>{q.decidedBy}, {fmt(q.decidedAt)}</small>}{q.decisionNote && <small>{q.decisionNote}</small>}</td>
                </tr>
              ))}
              {!d.requests.length && <tr><td colSpan={4} style={{ padding: 18, color: '#8b98aa' }}>No request has been sent.</td></tr>}
            </tbody>
          </table></div>
        </div>
      </div>

      {open === 'pay' && <PaymentForm row={r} modes={paymentModes} onClose={() => setOpen(null)} onDone={done} />}
      {open === 'plan' && <PlanForm row={r} onClose={() => setOpen(null)} onDone={done} />}
      {open === 'total' && <TotalForm row={r} onClose={() => setOpen(null)} onDone={done} />}
      {open === 'discount' && <DiscountForm row={r} onClose={() => setOpen(null)} onDone={done} />}
    </section>
  )
}

/** A request that is waiting: accounts approves or rejects it here; admissions sees that it is with accounts. */
function PendingRequest({ q, total, canDecide, notify }: { q: StudentFees['requests'][number]; total: number; canDecide: boolean; notify: (m: string) => void }) {
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  const decide = (approve: boolean) => {
    if (!approve && note.trim().length < 3) return setError('Say why the request is rejected.')
    start(async () => {
      const res = await decideFeeChangeAction({ requestId: q.id, approve, note: note || null })
      if (!res.ok) return setError(res.error)
      notify(approve ? 'Request approved: the fees are updated' : 'Request rejected')
    })
  }
  return (
    <div className="panel fee-requests">
      <div className="panel-header"><div><h2>Fee update request waiting</h2><span>Asked by {q.requestedBy ?? 'admissions'} on {fmt(q.requestedAt)}.</span></div></div>
      <dl className="detail-list">
        <div><dt>Total fees</dt><dd>{q.newTotal !== total ? <>{inr(total)} → {inr(q.newTotal)}</> : 'No change'}</dd></div>
        <div><dt>Payment plan</dt><dd>{q.plan ? planLabel(q.plan) : 'No change'}</dd></div>
        <div><dt>Reason</dt><dd>{q.reason}</dd></div>
      </dl>
      {canDecide ? (
        <>
          <label className="full-label">Note (needed to reject)<textarea value={note} onChange={(e) => { setNote(e.target.value); setError('') }} placeholder="Optional when approving" /></label>
          {error && <p role="alert" className="form-problem">{error}</p>}
          <div className="fee-action-row" style={{ marginTop: 14 }}>
            <button className="button primary" disabled={pending} onClick={() => decide(true)}>{pending ? 'Saving…' : 'Approve and update fees'}</button>
            <button className="button secondary" disabled={pending} onClick={() => decide(false)}>Reject</button>
          </div>
        </>
      ) : <p className="section-hint" style={{ margin: '14px 0 0' }}>Accounts will approve or reject it. The fees change only when it is approved.</p>}
    </div>
  )
}

/** Admissions cannot change fees: this sends accounts a request for new total fees and/or another payment plan. */
function RequestForm({ d, notify }: { d: StudentFees; notify: (m: string) => void }) {
  const r = d.row
  const total = r.charged - r.discounted
  const [amount, setAmount] = useState('')
  const [withPlan, setWithPlan] = useState(false)
  const [plan, setPlan] = useState<PlanState>(() => newPlanState(r.nextDue ?? today()))
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  const next = amount ? Number(amount) * 100 : total
  const balance = r.balance + next - total // what would be left to pay
  function submit(e: React.FormEvent) {
    e.preventDefault()
    if (next === total && !withPlan) return setError('Enter new total fees, or ask for another payment plan.')
    if (balance < 0) return setError(`The student has already paid ${inr(r.paid)}: the total cannot be less than that.`)
    if (withPlan && balance > 0 && planStateProblem(plan, balance)) return setError(`Payment plan: ${planStateProblem(plan, balance)}`)
    if (reason.trim().length < 3) return setError('Say why the fees should change.')
    start(async () => {
      const res = await requestFeeChangeAction({ registrationId: r.registrationId, newTotal: next, reason, plan: withPlan && balance > 0 ? planPayload(plan, balance) : null })
      if (!res.ok) return setError(res.error)
      setAmount(''); setReason(''); setWithPlan(false)
      notify('Request sent to accounts')
    })
  }
  return (
    <form className="panel fee-actions" onSubmit={submit} noValidate>
      <div className="panel-header"><div><h2>Request a fee update</h2><span>Only accounts can change a student&apos;s fees. Fill in what should change; it takes effect when accounts approves.</span></div></div>
      <div className="form-grid">
        <label>New total fees (₹)<input inputMode="numeric" value={amount} placeholder={`Now ${(total / 100).toLocaleString('en-IN')}; leave empty to keep it`} autoComplete="off" onChange={(e) => { setAmount(e.target.value.replace(/\D/g, '').slice(0, 8)); setError('') }} />
          {next !== total && <small className="reg-note">{next > total ? `${inr(next - total)} more than now` : `${inr(total - next)} less than now`} · balance would be {inr(Math.max(balance, 0))}</small>}
        </label>
        <label>Payment plan
          <select value={withPlan ? 'yes' : 'no'} onChange={(e) => { setWithPlan(e.target.value === 'yes'); setError('') }}><option value="no">Keep as it is ({planLabel(r.plan)})</option><option value="yes">Ask for another plan</option></select>
        </label>
      </div>
      {withPlan && balance > 0 && <div style={{ marginTop: 16 }}><FeePlanEditor total={balance} value={plan} onChange={(s) => { setPlan(s); setError('') }} /></div>}
      <label className="full-label">Reason<span className="required-mark">*</span><textarea value={reason} onChange={(e) => { setReason(e.target.value); setError('') }} placeholder="Why the fees should change" /></label>
      {error && <p role="alert" className="form-problem">{error}</p>}
      <div className="fee-action-row" style={{ marginTop: 14 }}><button className="button primary" disabled={pending}><Send size={16} /> {pending ? 'Sending…' : 'Send request to accounts'}</button></div>
    </form>
  )
}
