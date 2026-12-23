'use client'
// B2B Partners (staff): the B2B inbox (send each partner lead to a branch, or turn it down), the partners (onboard with a
// login, edit, commission %, reset password, switch off) and each partner's students, income by month and payouts;
// each partner's links with QR codes (to download) and fee sheet (PDF or Word, shown in their portal).
import { useEffect, useState, useTransition } from 'react'
import { usePathname } from 'next/navigation'
import { ClipboardList, Copy, Eye, FileText, FileUp, KeyRound, Pencil, Plus, QrCode, Send, Trash2, Wallet, X } from 'lucide-react'
import { createPartnerAction, partnerDetailAction, partnerFeeSheetAction, placeB2bLeadAction, rejectB2bLeadAction, resetPartnerPasswordAction, updatePartnerAction } from '@/app/b2b-actions'
import { DateInput } from '@/components/date-input'
import { Err, Modal } from '@/components/modal'
import { useNavRouter } from '@/components/nav-progress'
import { useNotify } from '@/components/panel-shell'
import { ExportButton } from '@/components/export-button'
import { UploadButton } from '@/components/upload-button'
import type { B2bLeadRow, FeeSheet, PartnerFigures, PartnerRow, PartnerStudent, PayoutRow } from '@/modules/b2b/service'
import { FeeSheetView, ReferLinks } from '@/components/b2b-share'
import { PhoneInput } from '@/components/phone-input'

const inr = (p: number) => (p < 0 ? '−' : '') + '₹' + Math.round(Math.abs(p) / 100).toLocaleString('en-IN')
const day = (s: string) => new Date(s.length === 10 ? `${s}T00:00:00` : s).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
const monthName = (m: string) => new Date(`${m}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })
const STATUS: Record<string, string> = { new: 'New', contacted: 'Contacted', follow_up: 'Follow-up', demo: 'Demo', joined: 'Joined', not_joined: 'Not joined', dead: 'Dead' }
type Can = { create: boolean; update: boolean; assign: boolean; payout: boolean }

export function B2bPanel({ tab, state, q, partners, leads, branches, defaultPct, can }: {
  tab: 'inbox' | 'partners'; state: string; q: string; partners: PartnerRow[]; leads: B2bLeadRow[]; branches: { id: string; name: string }[]; defaultPct: number; can: Can
}) {
  const router = useNavRouter()
  const notify = useNotify()
  const path = usePathname()
  const go = (p: Record<string, string>) => router.push(`${path}?${new URLSearchParams(Object.entries({ tab, state, q, ...p }).filter(([, v]) => v))}`)
  const [editing, setEditing] = useState<{ row: PartnerRow | null } | null>(null)
  const [viewing, setViewing] = useState<PartnerRow | null>(null)
  const [sharing, setSharing] = useState<PartnerRow | null>(null)
  const [sheetOf, setSheetOf] = useState<PartnerRow | null>(null)
  const [secret, setSecret] = useState<{ email: string; password: string } | null>(null)
  const waiting = partners.reduce((n, p) => n + p.figures.waiting, 0)
  const sum = (k: keyof PartnerFigures) => partners.reduce((n, p) => n + p.figures[k], 0)

  return (
    <section className="page-container table-page col-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Overview / B2B Partners</p>
          <h1>B2B partners</h1>
          <p className="subheading">Businesses that send leads for a commission. Their leads wait here until you send each to a branch, where it is followed up as any lead (source B2B). They earn their % of every rupee their students pay (default {defaultPct}%, Settings → B2B).</p>
        </div>
        <div className="row-actions">
          <UploadButton kinds={['b2b_leads']} label="Upload leads" />
          {tab === 'inbox' ? <ExportButton list="b2b-leads" query={{ q, f: { state } }} /> : <><ExportButton list="b2b-partners" label="Export partners" /><ExportButton list="b2b-payouts" label="Export payouts" /></>}
          {can.create && <button type="button" className="button primary" onClick={() => setEditing({ row: null })}><Plus size={16} /> Onboard a partner</button>}
        </div>
      </div>

      <div className="table-summary">
        <div><strong>{partners.filter((p) => p.isActive).length}</strong><span>Active partners</span></div>
        <div><strong className={waiting ? 'text-amber' : ''}>{waiting}</strong><span>Leads waiting for a branch</span></div>
        <div><strong>{sum('registered')}</strong><span>Students registered</span></div>
        <div><strong className="text-green">{inr(sum('earned'))}</strong><span>Commission earned</span></div>
        <div><strong className={sum('due') > 0 ? 'text-red' : ''}>{inr(sum('due'))}</strong><span>Due to partners now</span></div>
      </div>

      <div className="cd-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'inbox'} className={tab === 'inbox' ? 'on' : ''} onClick={() => go({ tab: 'inbox' })}>B2B leads<b>{waiting}</b></button>
        <button type="button" role="tab" aria-selected={tab === 'partners'} className={tab === 'partners' ? 'on' : ''} onClick={() => go({ tab: 'partners' })}>Partners<b>{partners.length}</b></button>
      </div>

      {tab === 'inbox' ? <Inbox leads={leads} state={state} q={q} go={go} branches={branches} can={can} /> : (
        <div className="panel table-panel">
          <div className="table-scroll"><table>
            <thead><tr><th>Partner</th><th>Contact</th><th style={{ textAlign: 'right' }}>%</th><th style={{ textAlign: 'right' }}>Leads</th><th style={{ textAlign: 'right' }}>Students</th><th style={{ textAlign: 'right' }}>Fees collected</th><th style={{ textAlign: 'right' }}>Earned</th><th style={{ textAlign: 'right' }}>Paid out</th><th style={{ textAlign: 'right' }}>Due now</th><th style={{ textAlign: 'right' }}>Actions</th></tr></thead>
            <tbody>
              {partners.map((p) => (
                <tr key={p.id}>
                  <td><strong>{p.businessName}</strong><small>{[p.city, p.state].filter(Boolean).join(', ') || '—'}{!p.isActive && ' · switched off'}</small></td>
                  <td>{p.contactPerson}<small>{p.phone} · {p.email}</small></td>
                  <td style={{ textAlign: 'right' }}>{p.commissionPct ?? defaultPct}%{p.commissionPct == null && <small>default</small>}</td>
                  <td style={{ textAlign: 'right' }}>{p.figures.leads}<small>{p.figures.waiting} waiting</small></td>
                  <td style={{ textAlign: 'right' }}>{p.figures.registered}</td>
                  <td style={{ textAlign: 'right' }}>{inr(p.figures.collected)}<small>{inr(p.figures.pending)} pending</small></td>
                  <td style={{ textAlign: 'right' }} className="text-green">{inr(p.figures.earned)}<small>+{inr(p.figures.expected)} expected</small></td>
                  <td style={{ textAlign: 'right' }}>{inr(p.figures.paidOut)}</td>
                  <td style={{ textAlign: 'right' }}><strong className={p.figures.due > 0 ? 'text-red' : ''}>{inr(p.figures.due)}</strong></td>
                  <td><div className="row-actions" style={{ justifyContent: 'flex-end' }}>
                    <button type="button" className="filter-button" onClick={() => setViewing(p)}><Eye size={14} /> Students &amp; payouts</button>
                    <button type="button" className="filter-button" onClick={() => setSharing(p)}><QrCode size={14} /> Links &amp; QR</button>
                    <button type="button" className="filter-button" title={p.feeSheet ? p.feeSheet.name : 'No fee sheet yet'} onClick={() => setSheetOf(p)}><FileText size={14} /> Fee sheet{p.feeSheet ? '' : ' +'}</button>
                    {can.update && <button type="button" className="filter-button icon-only" title="Edit" aria-label={`Edit ${p.businessName}`} onClick={() => setEditing({ row: p })}><Pencil size={14} /></button>}
                  </div></td>
                </tr>
              ))}
              {!partners.length && <tr><td colSpan={10} style={{ textAlign: 'center', padding: 28, color: '#8b98aa' }}>No partners yet.{can.create ? ' Use “Onboard a partner”.' : ''}</td></tr>}
            </tbody>
          </table></div>
        </div>
      )}

      {editing && <PartnerForm row={editing.row} defaultPct={defaultPct} canUpdate={can.update} onClose={() => setEditing(null)}
        onDone={(m, s) => { setEditing(null); if (s) setSecret(s); router.refresh(); if (m) notify(m) }} />}
      {viewing && <PartnerDetail partner={viewing} canPayout={can.payout} onClose={() => setViewing(null)} />}
      {sharing && <Modal title={`${sharing.businessName} — links & QR codes`} onClose={() => setSharing(null)} wide>
        <p className="section-hint" style={{ marginTop: 0 }}>The partner sees the same in their portal. Whoever fills these in arrives in the B2B inbox under {sharing.businessName}{sharing.isActive ? '' : ' (switched off: the links do not work now)'}.</p>
        <ReferLinks code={sharing.refCode} partnerId={sharing.id} notify={notify} />
        <div className="modal-actions"><button type="button" className="button primary" onClick={() => setSharing(null)}>Done</button></div>
      </Modal>}
      {sheetOf && <FeeSheetForm partner={sheetOf} canUpdate={can.update} onClose={() => setSheetOf(null)} onChanged={(m) => { notify(m); router.refresh() }} />}
      {secret && <LoginShown secret={secret} onClose={() => setSecret(null)} />}
    </section>
  )
}

function Inbox({ leads, state, q, go, branches, can }: { leads: B2bLeadRow[]; state: string; q: string; go: (p: Record<string, string>) => void; branches: { id: string; name: string }[]; can: Can }) {
  const notify = useNotify()
  const router = useNavRouter()
  const [search, setSearch] = useState(q)
  const [pick, setPick] = useState<Record<string, string>>({})
  const [rejecting, setRejecting] = useState<B2bLeadRow | null>(null)
  const [showing, setShowing] = useState<B2bLeadRow | null>(null)
  const [pending, start] = useTransition()
  const send = (l: B2bLeadRow) => start(async () => {
    const b = pick[l.id]
    if (!b) return notify('Choose the branch first')
    const r = await placeB2bLeadAction(l.id, b)
    if (!r.ok) return notify(r.error)
    notify(r.data!.existing ? `Already a lead there (${r.data!.enquiryNo}): linked, no commission` : `Sent: lead ${r.data!.enquiryNo} in ${branches.find((x) => x.id === b)?.name}`)
    router.refresh()
  })
  return (
    <div className="panel table-panel">
      <div className="col-filters" style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', padding: 14 }}>
        <div className="col-presets" role="group" aria-label="Which leads">
          {[['waiting', 'Waiting for a branch'], ['placed', 'Sent to a branch'], ['rejected', 'Turned down / already a lead'], ['all', 'All']].map(([k, label]) => <button key={k} type="button" className={state === k ? 'on' : ''} onClick={() => go({ state: k })}>{label}</button>)}
        </div>
        <form onSubmit={(e) => { e.preventDefault(); go({ q: search.trim() }) }} style={{ marginLeft: 'auto' }}><input className="toolbar-select" value={search} placeholder="Name, phone, partner…" onChange={(e) => setSearch(e.target.value)} style={{ height: 34, padding: '0 12px', border: '1px solid #dcdff0', borderRadius: 999 }} /></form>
      </div>
      <div className="table-scroll"><table>
        <thead><tr><th>Received</th><th>Person</th><th>Course / details</th><th>Partner</th><th style={{ textAlign: 'right' }}>%</th><th>Where it is</th><th style={{ textAlign: 'right' }}>Action</th></tr></thead>
        <tbody>
          {leads.map((l) => (
            <tr key={l.id}>
              <td>{day(l.createdAt)}</td>
              <td><strong>{l.name}</strong><small>{l.phone}{l.email ? ` · ${l.email}` : ''}</small>
                {(l.kind === 'registration' || l.via === 'link') && <span className={`status-badge status-${l.kind === 'registration' ? 'green' : 'blue'}`} style={{ marginTop: 4 }}>{l.kind === 'registration' ? 'Registration form' : 'Partner’s link'}</span>}
                {l.details && <button type="button" className="filter-button" style={{ marginTop: 4 }} onClick={() => setShowing(l)}><ClipboardList size={13} /> Details</button>}</td>
              <td>{l.course ?? '—'}<small>{[l.qualification, l.location].filter(Boolean).join(' · ')}{l.remarks ? ` · “${l.remarks}”` : ''}</small></td>
              <td>{l.partner}</td>
              <td style={{ textAlign: 'right' }}>{l.pct}%</td>
              <td>{l.enquiryId ? <>{l.branch} · {l.enquiryNo}<small>{l.regNo ? `Registered ${l.regNo}` : STATUS[l.status ?? ''] ?? l.status}{l.nextFollowUp && !l.regNo ? ` · next ${day(l.nextFollowUp)}` : ''}</small>{l.rejected && <small className="text-amber">{l.rejected}</small>}</>
                : l.rejected ? <span className="text-red">Turned down<small>{l.rejected}</small></span> : <span className="text-amber" style={{ whiteSpace: 'nowrap' }}>Waiting</span>}</td>
              <td>{!l.enquiryId && !l.rejected && can.assign && (
                <div className="row-actions" style={{ justifyContent: 'flex-end' }}>
                  <select value={pick[l.id] ?? ''} aria-label="Branch" onChange={(e) => setPick({ ...pick, [l.id]: e.target.value })} style={{ height: 32, border: '1px solid #dcdff0', borderRadius: 8, padding: '0 8px', maxWidth: 170 }}>
                    <option value="">Branch…</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                  </select>
                  <button type="button" className="button primary small" disabled={pending || !pick[l.id]} onClick={() => send(l)}><Send size={13} /> Send</button>
                  <button type="button" className="filter-button icon-only" title="Turn down" aria-label="Turn down" onClick={() => setRejecting(l)}><X size={14} /></button>
                </div>
              )}</td>
            </tr>
          ))}
          {!leads.length && <tr><td colSpan={7} style={{ textAlign: 'center', padding: 28, color: '#8b98aa' }}>{state === 'waiting' ? 'No leads waiting: every partner lead has been sent to a branch.' : 'No leads here.'}</td></tr>}
        </tbody>
      </table></div>
      {showing?.details && <RegisterDetailsView lead={showing} onClose={() => setShowing(null)} />}
      {rejecting && <RejectForm lead={rejecting} onClose={() => setRejecting(null)} onDone={() => { setRejecting(null); notify('Lead turned down: the partner sees why'); router.refresh() }} />}
    </div>
  )
}

function RejectForm({ lead, onClose, onDone }: { lead: B2bLeadRow; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('')
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  return (
    <Modal title={`Turn down ${lead.name}?`} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await rejectB2bLeadAction(lead.id, reason); if (!r.ok) return setErr(r.error); onDone() }) }}>
        <p className="section-hint" style={{ marginTop: 0 }}>{lead.partner} sees this reason in their portal.</p>
        <div className="wl-form"><label className="wide">Reason<textarea required rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Wrong number, duplicate, out of our area…" /></label></div>
        <Err msg={err} />
        <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary wl-danger-fill" disabled={pending}>Turn down</button></div>
      </form>
    </Modal>
  )
}

function PartnerForm({ row, defaultPct, canUpdate, onClose, onDone }: { row: PartnerRow | null; defaultPct: number; canUpdate: boolean; onClose: () => void; onDone: (m: string, secret?: { email: string; password: string }) => void }) {
  const notify = useNotify()
  const [f, setF] = useState({ businessName: row?.businessName ?? '', contactPerson: row?.contactPerson ?? '', phone: row?.phone ?? '', email: row?.email ?? '', address: row?.address ?? '', city: row?.city ?? '', state: row?.state ?? '', gstNo: row?.gstNo ?? '', notes: row?.notes ?? '', commissionPct: row?.commissionPct == null ? '' : String(row.commissionPct), isActive: row?.isActive ?? true })
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value })
  const save = () => start(async () => {
    setErr('')
    if (row) {
      const r = await updatePartnerAction(row.id, f)
      if (!r.ok) return setErr(r.error)
      notify('Partner saved'); onDone('')
    } else {
      const r = await createPartnerAction(f)
      if (!r.ok) return setErr(r.error)
      onDone('Partner onboarded', { email: r.data!.email, password: r.data!.password })
    }
  })
  const reset = () => start(async () => {
    if (!row) return
    const r = await resetPartnerPasswordAction(row.id)
    if (!r.ok) return setErr(r.error)
    onDone('', { email: r.data!.email, password: r.data!.password })
  })
  return (
    <Modal title={row ? `Edit ${row.businessName}` : 'Onboard a business partner'} onClose={onClose} wide>
      <form onSubmit={(e) => { e.preventDefault(); save() }}>
        <div className="wl-form">
          <label className="wide">Business name<span className="required-mark">*</span><input required value={f.businessName} onChange={set('businessName')} placeholder="e.g. Bright Future Coaching Centre" /></label>
          <label>Contact person<span className="required-mark">*</span><input required value={f.contactPerson} onChange={set('contactPerson')} placeholder="Who leads it" /></label>
          <label>Phone<span className="required-mark">*</span><PhoneInput required value={f.phone} onChange={(v) => setF({ ...f, phone: v })} /></label>
          <label className="wide">E-mail (their login)<span className="required-mark">*</span><input required type="email" value={f.email} onChange={set('email')} /></label>
          <label className="wide">Address<input value={f.address} onChange={set('address')} /></label>
          <label>City<input value={f.city} onChange={set('city')} /></label>
          <label>State<input value={f.state} onChange={set('state')} /></label>
          <label>GST no.<input value={f.gstNo} onChange={set('gstNo')} /></label>
          <label>Commission %<input type="number" min="0" max="100" step="0.5" value={f.commissionPct} onChange={set('commissionPct')} placeholder={`Default: ${defaultPct}%`} /><small className="reg-note">Of every rupee their students pay. Empty = the default. A change applies to leads they send from now on.</small></label>
          <label className="wide">Notes<textarea rows={2} value={f.notes} onChange={set('notes')} /></label>
          {row && <label className="wide" style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" checked={f.isActive} onChange={(e) => setF({ ...f, isActive: e.target.checked })} style={{ width: 'auto', margin: 0 }} /> Active (their login works and they can send leads)</label>}
        </div>
        {!row && <p className="section-hint">A login is made for the e-mail with a password shown once on the next screen: give both to the partner. They choose their own password when they first sign in.</p>}
        <Err msg={err} />
        <div className="modal-actions">
          {row && canUpdate && <button type="button" className="button secondary" disabled={pending} onClick={reset}><KeyRound size={14} /> New password</button>}
          <span style={{ flex: 1 }} />
          <button type="button" className="button secondary" onClick={onClose}>Cancel</button>
          <button className="button primary" disabled={pending}>{pending ? 'Saving…' : row ? 'Save' : 'Onboard and make the login'}</button>
        </div>
      </form>
    </Modal>
  )
}

function LoginShown({ secret, onClose }: { secret: { email: string; password: string }; onClose: () => void }) {
  const notify = useNotify()
  const text = `Sign in at ${typeof window !== 'undefined' ? window.location.origin : ''}/login\nE-mail: ${secret.email}\nPassword: ${secret.password}`
  return (
    <Modal title="The partner's login" onClose={onClose}>
      <p className="section-hint" style={{ marginTop: 0 }}>Shown only now. Give it to the partner; they choose their own password when they first sign in.</p>
      <pre className="b2b-secret">{text}</pre>
      <div className="modal-actions"><button type="button" className="button secondary" onClick={() => { navigator.clipboard?.writeText(text); notify('Copied') }}><Copy size={14} /> Copy</button><button type="button" className="button primary" onClick={onClose}>Done</button></div>
    </Modal>
  )
}

function PartnerDetail({ partner, canPayout, onClose }: { partner: PartnerRow; canPayout: boolean; onClose: () => void }) {
  const [d, setD] = useState<{ students: PartnerStudent[]; months: { month: string; collected: number; earned: number; paidOut: number }[]; payouts: PayoutRow[]; figures: PartnerFigures } | null>(null)
  const [err, setErr] = useState('')
  const [paying, setPaying] = useState(false)
  const load = () => partnerDetailAction(partner.id).then((r) => (r.ok ? setD(r.data!) : setErr(r.error)))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void load() }, [partner.id])
  const f = d?.figures ?? partner.figures
  return (
    <Modal title={`${partner.businessName} — students, income and payouts`} onClose={onClose} wide>
      <div className="table-summary">
        <div><strong>{f.registered}</strong><span>Students</span></div>
        <div><strong>{inr(f.collected)}</strong><span>Fees paid · {inr(f.pending)} pending</span></div>
        <div><strong className="text-green">{inr(f.earned)}</strong><span>Earned · +{inr(f.expected)} expected</span></div>
        <div><strong>{inr(f.paidOut)}</strong><span>Paid out</span></div>
        <div><strong className={f.due > 0 ? 'text-red' : 'text-green'}>{inr(f.due)}</strong><span>Due now</span></div>
      </div>
      {canPayout && <div className="row-actions" style={{ margin: '10px 0' }}><button type="button" className="button primary" onClick={() => setPaying(true)}><Wallet size={15} /> Record a payout{f.due > 0 ? ` (due ${inr(f.due)})` : ''}</button></div>}
      <Err msg={err} />
      {!d ? <p className="section-hint">Loading…</p> : <>
        <h3 className="b2b-h">Students</h3>
        <div className="table-scroll" style={{ maxHeight: 260 }}><table style={{ minWidth: 0 }}>
          <thead><tr><th>Student</th><th>Course</th><th style={{ textAlign: 'right' }}>Fee</th><th style={{ textAlign: 'right' }}>Paid</th><th style={{ textAlign: 'right' }}>Pending</th><th style={{ textAlign: 'right' }}>%</th><th style={{ textAlign: 'right' }}>Earned</th><th style={{ textAlign: 'right' }}>Expected</th></tr></thead>
          <tbody>{d.students.map((s) => <tr key={s.registrationId}><td><strong>{s.name}</strong><small>{s.regNo} · {s.branch} · {s.status.replace('_', ' ')}</small></td><td>{s.course}</td><td style={{ textAlign: 'right' }}>{inr(s.fee)}</td><td style={{ textAlign: 'right' }}>{inr(s.paid)}</td><td style={{ textAlign: 'right' }}>{inr(s.pending)}</td><td style={{ textAlign: 'right' }}>{s.pct}%</td><td style={{ textAlign: 'right' }} className="text-green">{inr(s.earned)}</td><td style={{ textAlign: 'right' }}>{inr(s.expected)}</td></tr>)}
            {!d.students.length && <tr><td colSpan={8} style={{ textAlign: 'center', color: '#8b98aa', padding: 18 }}>No registered students yet.</td></tr>}</tbody>
        </table></div>
        <h3 className="b2b-h">Month by month</h3>
        <div className="table-scroll" style={{ maxHeight: 220 }}><table style={{ minWidth: 0 }}>
          <thead><tr><th>Month</th><th style={{ textAlign: 'right' }}>Fees paid by their students</th><th style={{ textAlign: 'right' }}>Commission earned</th><th style={{ textAlign: 'right' }}>Paid out for it</th></tr></thead>
          <tbody>{d.months.map((m) => <tr key={m.month}><td>{monthName(m.month)}</td><td style={{ textAlign: 'right' }}>{inr(m.collected)}</td><td style={{ textAlign: 'right' }} className="text-green">{inr(m.earned)}</td><td style={{ textAlign: 'right' }}>{inr(m.paidOut)}</td></tr>)}
            {!d.months.length && <tr><td colSpan={4} style={{ textAlign: 'center', color: '#8b98aa', padding: 18 }}>Nothing yet.</td></tr>}</tbody>
        </table></div>
        <h3 className="b2b-h">Payouts</h3>
        <PayoutList payouts={d.payouts} />
      </>}
      {paying && <PayoutForm partner={partner} due={f.due} onClose={() => setPaying(false)} onDone={() => { setPaying(false); void load() }} />}
    </Modal>
  )
}

export function PayoutList({ payouts }: { payouts: PayoutRow[] }) {
  return (
    <div className="table-scroll" style={{ maxHeight: 240 }}><table style={{ minWidth: 0 }}>
      <thead><tr><th>Paid on</th><th>For</th><th style={{ textAlign: 'right' }}>Amount</th><th>How</th><th>Note</th><th>Proof</th></tr></thead>
      <tbody>{payouts.map((p) => <tr key={p.id}><td>{day(p.paidOn)}</td><td>{monthName(p.forMonth)}</td><td style={{ textAlign: 'right' }}><strong>{inr(p.amount)}</strong></td><td>{p.mode ?? '—'}{p.txnRef && <small>{p.txnRef}</small>}</td><td>{p.note ?? '—'}</td>
        <td>{p.proofName ? <a href={`/b2b-files/payout/${p.id}`} target="_blank" rel="noreferrer" className="filter-button"><FileText size={13} /> Proof</a> : '—'}</td></tr>)}
        {!payouts.length && <tr><td colSpan={6} style={{ textAlign: 'center', color: '#8b98aa', padding: 18 }}>No payouts yet.</td></tr>}</tbody>
    </table></div>
  )
}

function PayoutForm({ partner, due, onClose, onDone }: { partner: PartnerRow; due: number; onClose: () => void; onDone: () => void }) {
  const notify = useNotify()
  const router = useNavRouter()
  const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10)
  const lastMonth = (() => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return d.toISOString().slice(0, 7) })()
  const [f, setF] = useState({ amount: due > 0 ? String(Math.round(due) / 100) : '', forMonth: lastMonth, paidOn: today, mode: 'Bank transfer', txnRef: '', note: '' })
  const [file, setFile] = useState<File | null>(null)
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  return (
    <Modal title={`Payout to ${partner.businessName}`} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); start(async () => {
        const fd = new FormData(); fd.set('partnerId', partner.id); for (const [k, v] of Object.entries(f)) fd.set(k, v); if (file) fd.set('file', file)
        const r = await fetch('/api/b2b/payout', { method: 'POST', body: fd }).then((x) => x.json()).catch(() => ({ ok: false, error: 'Could not save: check the connection' }))
        if (!r.ok) return setErr(r.error)
        notify('Payout recorded: the amount due goes down by it'); router.refresh(); onDone()
      }) }}>
        <p className="section-hint" style={{ marginTop: 0 }}>Due now: <strong>{inr(due)}</strong>. Paying it in full brings their due to ₹0; their next students’ payments add to it again.</p>
        <div className="wl-form">
          <label>Amount (₹)<span className="required-mark">*</span><input required type="number" min="1" step="0.01" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></label>
          <label>For the month<span className="required-mark">*</span><input required type="month" value={f.forMonth} onChange={(e) => setF({ ...f, forMonth: e.target.value })} /></label>
          <label>Paid on<span className="required-mark">*</span><DateInput type="date" required value={f.paidOn} max={today} onChange={(e) => setF({ ...f, paidOn: e.target.value })} /></label>
          <label>How<input value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })} placeholder="Bank transfer, UPI, cheque…" /></label>
          <label className="wide">Transaction / cheque no.<input value={f.txnRef} onChange={(e) => setF({ ...f, txnRef: e.target.value })} /></label>
          <label className="wide">Note<input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
          <label className="wide">Proof (bank slip, screenshot, PDF)<input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /><small className="reg-note">The partner sees it in their portal. Up to 5 MB.</small></label>
        </div>
        <Err msg={err} />
        <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={pending}>{pending ? 'Saving…' : 'Record payout'}</button></div>
      </form>
    </Modal>
  )
}

/** What a student sent with a partner's registration form. Sent to a branch, it fills the student's details there. */
function RegisterDetailsView({ lead, onClose }: { lead: B2bLeadRow; onClose: () => void }) {
  const d = lead.details!
  const rows: [string, string | null | undefined][] = [
    ['Name', `${d.firstName} ${d.lastName ?? ''}`.trim()], ['Mobile', d.phone], ['Other mobile', d.altPhone], ['E-mail', d.email],
    ['Date of birth', d.dob ? day(d.dob) : null], ['Gender', d.gender], ['Aadhaar', d.aadhaarNo ? `XXXX XXXX ${d.aadhaarNo.slice(-4)}` : null],
    ['Father', d.fatherName], ['Mother', d.motherName], ['Parent’s mobile', d.guardianPhone], ['Address', d.address],
    ['Qualification', d.qualification], ['School / college / company', d.schoolOrCollege], ['Course', d.course], ['Centre / city', d.location],
  ]
  return (
    <Modal title={`${lead.name} — registration form`} onClose={onClose}>
      <p className="section-hint" style={{ marginTop: 0 }}>Sent with {lead.partner}’s registration link. Send it to a branch: it becomes a lead there with these details, and <strong>Register</strong> on that lead opens with them filled in (the student counts for {lead.partner}).</p>
      <dl className="b2b-dl" style={{ display: 'grid', gridTemplateColumns: '170px 1fr', gap: '6px 12px', margin: 0 }}>
        {rows.map(([k, v]) => <div key={k} style={{ display: 'contents' }}><dt style={{ color: '#6b7394' }}>{k}</dt><dd style={{ margin: 0, fontWeight: 600 }}>{v || '—'}</dd></div>)}
      </dl>
      <div className="modal-actions"><button type="button" className="button primary" onClick={onClose}>Close</button></div>
    </Modal>
  )
}

/** A partner's fee sheet: see it, give or replace it (PDF or Word .docx), take it away. */
function FeeSheetForm({ partner, canUpdate, onClose, onChanged }: { partner: PartnerRow; canUpdate: boolean; onClose: () => void; onChanged: (m: string) => void }) {
  const [sheet, setSheet] = useState<FeeSheet | null | undefined>(undefined)
  const [file, setFile] = useState<File | null>(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const load = () => partnerFeeSheetAction(partner.id).then((r) => (r.ok ? setSheet(r.data ?? null) : setErr(r.error)))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void load() }, [partner.id])
  const upload = async () => {
    if (!file) return setErr('Choose the PDF or Word file')
    setBusy(true); setErr('')
    const fd = new FormData(); fd.set('partnerId', partner.id); fd.set('file', file)
    const r = await fetch('/api/b2b/fee-sheet', { method: 'POST', body: fd }).then((x) => x.json()).catch(() => ({ ok: false, error: 'Upload failed: check the connection' }))
    setBusy(false)
    if (!r.ok) return setErr(r.error)
    setFile(null); onChanged(`Fee sheet ${sheet ? 'replaced' : 'given'}: ${partner.businessName} sees it in their portal`); void load()
  }
  const remove = async () => {
    setBusy(true); setErr('')
    const r = await fetch(`/api/b2b/fee-sheet?partner=${partner.id}`, { method: 'DELETE' }).then((x) => x.json()).catch(() => ({ ok: false, error: 'Could not remove it: check the connection' }))
    setBusy(false)
    if (!r.ok) return setErr(r.error)
    onChanged('Fee sheet removed'); setSheet(null)
  }
  return (
    <Modal title={`${partner.businessName} — fee sheet`} onClose={onClose} wide>
      <p className="section-hint" style={{ marginTop: 0 }}>The fees this partner tells their students (they can differ by location). Upload a <strong>PDF</strong> or a <strong>Word file (.docx)</strong>: a Word file’s tables are shown as tables in the partner’s portal. A new file replaces the one before.</p>
      {sheet === undefined ? <p className="section-hint">Loading…</p> : sheet ? <FeeSheetView partnerId={partner.id} sheet={sheet} /> : <p className="section-hint"><strong>No fee sheet yet.</strong></p>}
      {canUpdate && <label className="bu-file" style={{ marginTop: 12 }}><FileUp size={22} /><span>{file ? <strong>{file.name}</strong> : sheet ? 'Choose a new file to replace it (PDF or .docx, up to 10 MB)' : 'Choose the fee sheet (PDF or .docx, up to 10 MB)'}</span>
        <input type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setErr('') }} /></label>}
      <Err msg={err} />
      <div className="modal-actions">
        {canUpdate && sheet && <button type="button" className="button secondary wl-danger" disabled={busy} onClick={remove}><Trash2 size={14} /> Remove</button>}
        <span style={{ flex: 1 }} />
        <button type="button" className="button secondary" onClick={onClose}>Close</button>
        {canUpdate && <button type="button" className="button primary" disabled={busy || !file} onClick={upload}>{busy ? 'Saving…' : sheet ? 'Replace' : 'Upload'}</button>}
      </div>
    </Modal>
  )
}
