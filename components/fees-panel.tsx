'use client'

import { useEffect, useState, useTransition } from 'react'
import { X } from 'lucide-react'
import { applyDiscountAction, loadReceiptsAction, queryFeesAction, recordPaymentAction } from '@/app/actions'
import { ListToolbar, opts, SortTh } from '@/components/list-toolbar'
import { Pager } from '@/components/pager'
import { usePagedList } from '@/components/use-paged-list'
import type { Summaries } from '@/modules/reports/service'
import type { FeeRow } from '@/modules/fees/service'
import { DateInput } from '@/components/date-input'

const inr = (paise: number) => '₹' + (paise / 100).toLocaleString('en-IN')
const fmt = (d: string | null) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—')
const val = (fd: FormData, k: string) => { const v = fd.get(k); return typeof v === 'string' && v.trim() !== '' ? v.trim() : null }
const toPaise = (v: string | null) => (v ? Math.round(Number(v) * 100) : 0)

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.currentTarget === e.target && onClose()}>
      <div className="modal-card step-modal">
        <div className="modal-head"><div><h2>{title}</h2></div><button type="button" className="icon-button" onClick={onClose} aria-label="Close"><X size={18} /></button></div>
        {children}
      </div>
    </div>
  )
}

export function FeesPanel({
  rows, total, summary, paymentModes, departments, canCollect, canDiscount, notify,
}: {
  rows: FeeRow[]
  total: number
  summary: Summaries['fees']
  paymentModes: { id: string; value: string }[]
  departments: { id: string; name: string }[]
  canCollect: boolean
  canDiscount: boolean
  notify: (m: string) => void
}) {
  const list = usePagedList({ rows, total }, queryFeesAction)
  const [paying, setPaying] = useState<FeeRow | null>(null)
  const [discounting, setDiscounting] = useState<FeeRow | null>(null)
  const [receiptsFor, setReceiptsFor] = useState<FeeRow | null>(null)
  return (
    <section className="page-container table-page">
      <div className="page-heading">
        <div><p className="eyebrow">Management / Fees</p><h1>Fee management</h1><p className="subheading">Balance is always calculated from the ledger, never typed in.</p></div>
      </div>
      <div className="table-summary">
        <div><strong className="text-green">{inr(summary.collected)}</strong><span>Collected</span></div>
        <div><strong className="text-amber">{inr(summary.pending)}</strong><span>Pending dues</span></div>
        <div><strong className="text-red">{summary.overdue}</strong><span>Overdue installments</span></div>
        <div><strong>{summary.registrations.toLocaleString('en-IN')}</strong><span>Registrations</span></div>
      </div>
      <div className="panel table-panel">
        <ListToolbar list={list} placeholder="Search by registration ID, name or phone…" dateLabel="Next due" dateFuture
          filters={[
            { key: 'balance', label: 'Balance', options: [{ value: 'due', label: 'Has dues' }, { value: 'overdue', label: 'Overdue' }, { value: 'cleared', label: 'Cleared' }] },
            { key: 'status', label: 'Registration', options: [{ value: 'active', label: 'Active' }, { value: 'on_hold', label: 'On hold' }, { value: 'discontinued', label: 'Discontinued' }, { value: 'completed', label: 'Completed' }] },
            { key: 'dept', label: 'Department', options: opts(departments, (d) => d.id, (d) => d.name) },
          ]}
          sorts={[
            { key: 'due', label: 'Next due, soonest', dir: 'asc' }, { key: 'balance', label: 'Balance, highest', dir: 'desc' }, { key: 'balance', label: 'Balance, lowest', dir: 'asc' },
            { key: 'paid', label: 'Paid, highest', dir: 'desc' }, { key: 'total', label: 'Total, highest', dir: 'desc' },
            { key: 'name', label: 'Name A–Z', dir: 'asc' }, { key: 'reg', label: 'Registration ID', dir: 'asc' }, { key: 'enrolled', label: 'Enrolled, latest', dir: 'desc' },
          ]} />
        <div className="table-scroll">
          <table>
            <thead><tr><SortTh list={list} k="reg">Registration ID</SortTh><SortTh list={list} k="name">Student</SortTh><th>Course</th><SortTh list={list} k="total" first="desc">Total</SortTh><SortTh list={list} k="paid" first="desc">Paid</SortTh><SortTh list={list} k="balance" first="desc">Balance</SortTh><SortTh list={list} k="due">Next installment</SortTh><th /></tr></thead>
            <tbody>
              {list.rows.map((r) => (
                <tr key={r.registrationId}>
                  <td><strong className="id-text">{r.regNo}</strong></td>
                  <td><div><strong>{r.name}</strong><span style={{ display: 'block' }}>{r.phone}</span></div></td>
                  <td>{r.course}</td>
                  <td>{inr(r.charged - r.discounted)}{r.discounted > 0 && <small>after {inr(r.discounted)} discount</small>}</td>
                  <td>{inr(r.paid)}</td>
                  <td><strong className={r.balance > 0 ? 'text-amber' : 'text-green'}>{r.balance > 0 ? inr(r.balance) : 'Cleared'}</strong></td>
                  <td>{r.nextDue ? <span className={r.daysOverdue > 0 ? 'due-text' : ''}>{fmt(r.nextDue)} · {inr(r.nextDueAmount ?? 0)}{r.daysOverdue > 0 ? ` · ${r.daysOverdue}d overdue` : ''}</span> : '—'}</td>
                  <td>
                    <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                      {r.paid > 0 && <button className="filter-button" onClick={() => setReceiptsFor(r)}>Receipts</button>}
                      {canCollect && r.balance > 0 && <button className="filter-button" onClick={() => setPaying(r)}>Record payment</button>}
                      {canDiscount && r.balance > 0 && <button className="filter-button" onClick={() => setDiscounting(r)}>Discount</button>}
                    </div>
                  </td>
                </tr>
              ))}
              {!list.rows.length && !list.loading && <tr><td colSpan={8} style={{ textAlign: 'center', padding: 28, color: '#8b98aa' }}>{list.filtered ? 'Nothing matches these filters.' : 'No registrations to collect fees from yet.'}</td></tr>}
            </tbody>
          </table>
        </div>
        <Pager page={list.page} pages={list.pages} total={list.total} shown={list.rows.length} loading={list.loading} setPage={list.setPage} noun="registrations" />
      </div>
      {paying && <PaymentForm row={paying} modes={paymentModes} onClose={() => setPaying(null)} onDone={(m) => { const row = paying; setPaying(null); notify(m); setReceiptsFor(row) }} />}
      {receiptsFor && <ReceiptsList row={receiptsFor} onClose={() => setReceiptsFor(null)} />}
      {discounting && <DiscountForm row={discounting} onClose={() => setDiscounting(null)} onDone={(m) => { setDiscounting(null); notify(m) }} />}
    </section>
  )
}

function PaymentForm({ row, modes, onClose, onDone }: { row: FeeRow; modes: { id: string; value: string }[]; onClose: () => void; onDone: (m: string) => void }) {
  const [amount, setAmount] = useState('')
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  const remaining = row.balance - toPaise(amount)
  const needsNext = remaining > 0

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    start(async () => {
      const res = await recordPaymentAction({
        registrationId: row.registrationId, amount: toPaise(amount), modeId: val(fd, 'mode') ?? '',
        txnRef: val(fd, 'txnRef'),
        nextInstallmentDate: needsNext ? val(fd, 'nextDate') : null,
        nextInstallmentAmount: needsNext ? toPaise(val(fd, 'nextAmount')) : null,
      })
      if (!res.ok) return setError(res.error)
      onDone(`Receipt ${res.data?.receiptNo} issued`)
    })
  }

  return (
    <Modal title={`Record payment — ${row.regNo}`} onClose={onClose}>
      <p className="section-hint" style={{ margin: '-8px 0 14px' }}>{row.name} · outstanding <strong>{inr(row.balance)}</strong></p>
      <form onSubmit={submit}>
        <div className="form-grid">
          <label>Amount received (₹)<span className="required-mark">*</span><input type="number" min="1" step="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
          <label>Mode of payment<span className="required-mark">*</span><select name="mode" required defaultValue=""><option value="" disabled>Select mode</option>{modes.map((m) => <option key={m.id} value={m.id}>{m.value}</option>)}</select></label>
          <label>Transaction / cheque ref<input name="txnRef" placeholder="Optional" /></label>
          {needsNext && amount && (
            <>
              <label>Next installment date<span className="required-mark">*</span><DateInput name="nextDate" type="date" required /></label>
              <label>Next installment amount (₹)<span className="required-mark">*</span><input name="nextAmount" type="number" min="1" step="0.01" required max={remaining / 100} /></label>
            </>
          )}
        </div>
        {amount && <p className="section-hint" style={{ margin: '12px 0 0' }}>{remaining > 0 ? `Balance after this payment: ${inr(remaining)}` : remaining === 0 ? 'This clears the fee.' : 'Amount is more than the balance.'}</p>}
        {error && <p role="alert" style={{ color: '#dc2626', fontSize: 11, marginTop: 10 }}>{error}</p>}
        <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={pending}>{pending ? 'Saving…' : 'Save & issue receipt'}</button></div>
      </form>
    </Modal>
  )
}

function DiscountForm({ row, onClose, onDone }: { row: FeeRow; onClose: () => void; onDone: (m: string) => void }) {
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    start(async () => {
      const res = await applyDiscountAction({ registrationId: row.registrationId, amount: toPaise(val(fd, 'amount')), reason: val(fd, 'reason') ?? '' })
      if (!res.ok) return setError(res.error)
      onDone('Discount applied')
    })
  }
  return (
    <Modal title={`Discount — ${row.regNo}`} onClose={onClose}>
      <p className="section-hint" style={{ margin: '-8px 0 14px' }}>{row.name} · outstanding <strong>{inr(row.balance)}</strong>. Above 25% of the fee needs a manager.</p>
      <form onSubmit={submit}>
        <div className="form-grid"><label>Discount amount (₹)<span className="required-mark">*</span><input name="amount" type="number" min="1" step="0.01" required /></label></div>
        <label className="full-label">Reason<span className="required-mark">*</span><textarea name="reason" required minLength={3} /></label>
        {error && <p role="alert" style={{ color: '#dc2626', fontSize: 11, marginTop: 10 }}>{error}</p>}
        <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={pending}>{pending ? 'Saving…' : 'Apply discount'}</button></div>
      </form>
    </Modal>
  )
}

function ReceiptsList({ row, onClose }: { row: FeeRow; onClose: () => void }) {
  const [items, setItems] = useState<{ receiptNo: string; amount: number; paidAt: string; mode: string }[] | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    loadReceiptsAction(row.registrationId).then((r) => (r.ok ? setItems(r.data ?? []) : setError(r.error)))
  }, [row.registrationId])
  return (
    <Modal title={`Receipts — ${row.regNo}`} onClose={onClose}>
      <p className="section-hint" style={{ margin: '-8px 0 14px' }}>{row.name}</p>
      {error && <p role="alert" style={{ color: '#dc2626', fontSize: 11 }}>{error}</p>}
      {!items && !error && <p style={{ fontSize: 12, color: '#8b98aa' }}>Loading…</p>}
      {items && (
        <table style={{ width: '100%' }}>
          <thead><tr><th style={{ textAlign: 'left' }}>Receipt</th><th style={{ textAlign: 'left' }}>Date</th><th style={{ textAlign: 'left' }}>Mode</th><th style={{ textAlign: 'right' }}>Amount</th><th /></tr></thead>
          <tbody>
            {items.map((i) => (
              <tr key={i.receiptNo}>
                <td><strong className="id-text">{i.receiptNo}</strong></td>
                <td>{fmt(i.paidAt)}</td><td>{i.mode}</td><td style={{ textAlign: 'right' }}>{inr(i.amount)}</td>
                <td style={{ textAlign: 'right' }}><a className="filter-button" href={`/receipts/${encodeURIComponent(i.receiptNo)}`} target="_blank" rel="noreferrer">Print</a></td>
              </tr>
            ))}
            {!items.length && <tr><td colSpan={5} style={{ padding: 16, color: '#8b98aa' }}>No receipts yet.</td></tr>}
          </tbody>
        </table>
      )}
      <div className="modal-actions"><button className="button secondary" onClick={onClose}>Close</button></div>
    </Modal>
  )
}
