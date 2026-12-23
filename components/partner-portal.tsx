'use client'
// The B2B partner's portal: what they sent and what it became. Overview (leads, students, fees, income earned /
// expected / paid out / due), My leads (add one, upload a sheet, each lead's follow-ups), Students (fees paid and
// pending, commission on each), Payouts (history with proof), Fee structure (the sheet the institute gave them) and
// My links & QR (their lead and registration forms to share, with QR codes).
import { useEffect, useState, useTransition } from 'react'
import Image from 'next/image'
import { CalendarClock, Download, FileSpreadsheet, FileText, FileUp, Handshake, History, LogOut, Plus, QrCode, Users, Wallet } from 'lucide-react'
import { partnerAddLeadAction, partnerTimelineAction } from '@/app/b2b-actions'
import { logoutAction } from '@/app/login/actions'
import { Err, Modal } from '@/components/modal'
import { useNavRouter } from '@/components/nav-progress'
import { PayoutList } from '@/components/b2b-panel'
import type { B2bLeadRow, FeeSheet, PartnerFigures, PartnerStudent, PayoutRow } from '@/modules/b2b/service'
import { FeeSheetView, ReferLinks } from '@/components/b2b-share'
import { PhoneInput } from '@/components/phone-input'

const inr = (p: number) => (p < 0 ? '−' : '') + '₹' + Math.round(Math.abs(p) / 100).toLocaleString('en-IN')
const day = (s: string) => new Date(s.length === 10 ? `${s}T00:00:00` : s).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
const monthName = (m: string) => new Date(`${m}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })
const STATUS: Record<string, string> = { new: 'New', contacted: 'Contacted', follow_up: 'In follow-up', demo: 'Demo', joined: 'Joined', not_joined: 'Not joined', dead: 'Closed' }

type Props = {
  partner: { id: string; businessName: string; contactPerson: string; email: string; phone: string; city: string | null; pct: number; refCode: string }
  feeSheet: FeeSheet | null
  figures: PartnerFigures; leads: B2bLeadRow[]; students: PartnerStudent[]; months: { month: string; collected: number; earned: number; paidOut: number }[]; payouts: PayoutRow[]
}

/** Where a lead stands, in the partner's words. */
function leadState(l: B2bLeadRow): { text: string; tone: 'amber' | 'blue' | 'green' | 'red' | 'slate' } {
  if (l.rejected && !l.enquiryId) return { text: `Not taken: ${l.rejected}`, tone: 'red' }
  if (l.rejected) return { text: 'Already with the institute before you sent it', tone: 'slate' }
  if (!l.enquiryId) return { text: l.kind === 'registration' ? 'Registration form received: being sent to a branch' : 'Received: being sent to a branch', tone: 'amber' }
  if (l.regNo) return { text: `Registered (${l.regNo})`, tone: 'green' }
  if (l.status === 'not_joined' || l.status === 'dead') return { text: STATUS[l.status], tone: 'red' }
  return { text: `${STATUS[l.status ?? 'new'] ?? l.status} · ${l.branch}`, tone: 'blue' }
}

export function PartnerPortal({ partner, feeSheet, figures: f, leads, students, months, payouts }: Props) {
  const [tab, setTab] = useState<'overview' | 'leads' | 'students' | 'payouts' | 'fees' | 'links'>('overview')
  const [toast, setToast] = useState('')
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(''), 2500); return () => clearTimeout(t) }, [toast])
  const [adding, setAdding] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [history, setHistory] = useState<B2bLeadRow | null>(null)
  const TABS = [['overview', 'Overview', Handshake], ['leads', `My leads (${leads.length})`, Users], ['students', `Students (${students.length})`, FileSpreadsheet], ['payouts', `Payouts (${payouts.length})`, Wallet], ['fees', 'Fee structure', FileText], ['links', 'My links & QR', QrCode]] as const
  return (
    <div className="pp-shell">
      <header className="pp-top">
        <Image src="/tce.webp" alt="techcadd" width={940} height={270} className="pp-logo" priority />
        <div className="pp-who"><strong>{partner.businessName}</strong><span>{partner.contactPerson} · Partner · {partner.pct}% commission</span></div>
        <form action={logoutAction}><button type="submit" className="filter-button"><LogOut size={14} /> Sign out</button></form>
      </header>
      <main className="pp-main">
        <div className="pp-tabs" role="tablist">{TABS.map(([k, label, Icon]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}><Icon size={15} /> {label}</button>)}</div>

        {tab === 'overview' && <>
          <div className="pp-cards">
            <div className="pp-card"><span>Leads sent</span><strong>{f.leads}</strong><small>{f.waiting} being sent to a branch · {f.inFollowUp} in follow-up</small></div>
            <div className="pp-card"><span>Students registered</span><strong className="text-green">{f.registered}</strong><small>{f.lost} not joined / not taken</small></div>
            <div className="pp-card"><span>Fees of your students</span><strong>{inr(f.fees)}</strong><small>{inr(f.collected)} paid · {inr(f.pending)} pending</small></div>
            <div className="pp-card hi"><span>Income earned</span><strong>{inr(f.earned)}</strong><small>{partner.pct}% of what your students paid</small></div>
            <div className="pp-card"><span>Expected income</span><strong>{inr(f.expected)}</strong><small>when the pending fees are paid</small></div>
            <div className="pp-card"><span>Paid to you</span><strong>{inr(f.paidOut)}</strong><small>Due now: <b className={f.due > 0 ? 'text-amber' : ''}>{inr(f.due)}</b></small></div>
          </div>
          <div className="panel" style={{ padding: 18 }}>
            <div className="panel-header"><div><h2>Income month by month</h2><span>Your commission on the fees your students paid each month, and what was paid to you for it.</span></div></div>
            <div className="table-scroll"><table style={{ minWidth: 0 }}>
              <thead><tr><th>Month</th><th style={{ textAlign: 'right' }}>Fees paid</th><th style={{ textAlign: 'right' }}>Your income</th><th style={{ textAlign: 'right' }}>Paid to you</th></tr></thead>
              <tbody>{months.map((m) => <tr key={m.month}><td>{monthName(m.month)}</td><td style={{ textAlign: 'right' }}>{inr(m.collected)}</td><td style={{ textAlign: 'right' }} className="text-green">{inr(m.earned)}</td><td style={{ textAlign: 'right' }}>{inr(m.paidOut)}</td></tr>)}
                {!months.length && <tr><td colSpan={4} style={{ textAlign: 'center', padding: 22, color: '#8b98aa' }}>Nothing yet: your income starts with your students’ first fee payments.</td></tr>}</tbody>
            </table></div>
          </div>
        </>}

        {tab === 'leads' && (
          <div className="panel table-panel">
            <div className="panel-header" style={{ padding: 16 }}><div><h2>My leads</h2><span>Every person you sent and where they stand. The institute sends each to a branch and follows it up.</span></div>
              <div className="row-actions"><Downloads list="leads" /><button type="button" className="filter-button" onClick={() => setUploading(true)}><FileUp size={14} /> Upload a sheet</button><button type="button" className="button primary" onClick={() => setAdding(true)}><Plus size={15} /> Add a lead</button></div></div>
            <div className="table-scroll"><table>
              <thead><tr><th>Sent</th><th>Person</th><th>Course</th><th>Where it stands</th><th>Next follow-up</th><th /></tr></thead>
              <tbody>{leads.map((l) => { const st = leadState(l); return (
                <tr key={l.id}><td>{day(l.createdAt)}</td><td><strong>{l.name}</strong><small>{l.phone}{l.via === 'link' ? ` · ${l.kind === 'registration' ? 'registration form' : 'from your link'}` : ''}</small></td><td>{l.course ?? '—'}</td>
                  <td><span className={`status-badge status-${st.tone}`}><span className="status-dot" />{st.text}</span></td>
                  <td>{l.nextFollowUp && !l.regNo ? day(l.nextFollowUp) : '—'}</td>
                  <td>{l.enquiryId && <button type="button" className="filter-button" onClick={() => setHistory(l)}><History size={13} /> Follow-ups</button>}</td></tr>
              ) })}
                {!leads.length && <tr><td colSpan={6} style={{ textAlign: 'center', padding: 26, color: '#8b98aa' }}>No leads yet: add one or upload a sheet.</td></tr>}</tbody>
            </table></div>
          </div>
        )}

        {tab === 'students' && (
          <div className="panel table-panel">
            <div className="panel-header" style={{ padding: 16 }}><div><h2>Your registered students</h2><span>Their fees and your income on each: {partner.pct}% of every rupee they pay (the % of a lead is the one when you sent it).</span></div><Downloads list="students" /></div>
            <div className="table-scroll"><table>
              <thead><tr><th>Student</th><th>Course</th><th>Joined</th><th style={{ textAlign: 'right' }}>Fee</th><th style={{ textAlign: 'right' }}>Paid</th><th style={{ textAlign: 'right' }}>Pending</th><th style={{ textAlign: 'right' }}>Your income</th><th style={{ textAlign: 'right' }}>Expected</th></tr></thead>
              <tbody>{students.map((s) => <tr key={s.registrationId}><td><strong>{s.name}</strong><small>{s.regNo} · {s.branch}{s.status !== 'active' ? ` · ${s.status.replace('_', ' ')}` : ''}</small></td><td>{s.course}</td><td>{day(s.enrolled)}</td>
                <td style={{ textAlign: 'right' }}>{inr(s.fee)}</td><td style={{ textAlign: 'right' }}>{inr(s.paid)}</td><td style={{ textAlign: 'right' }} className={s.pending ? 'text-amber' : ''}>{inr(s.pending)}</td>
                <td style={{ textAlign: 'right' }} className="text-green"><strong>{inr(s.earned)}</strong><small>{s.pct}%</small></td><td style={{ textAlign: 'right' }}>{inr(s.expected)}</td></tr>)}
                {!students.length && <tr><td colSpan={8} style={{ textAlign: 'center', padding: 26, color: '#8b98aa' }}>No registered students yet.</td></tr>}</tbody>
              {students.length > 0 && <tfoot><tr><td colSpan={3} style={{ textAlign: 'right', fontWeight: 700 }}>Total</td><td style={{ textAlign: 'right' }}>{inr(f.fees)}</td><td style={{ textAlign: 'right' }}>{inr(f.collected)}</td><td style={{ textAlign: 'right' }}>{inr(f.pending)}</td><td style={{ textAlign: 'right', fontWeight: 800 }}>{inr(f.earned)}</td><td style={{ textAlign: 'right' }}>{inr(f.expected)}</td></tr></tfoot>}
            </table></div>
          </div>
        )}

        {tab === 'payouts' && (
          <div className="panel" style={{ padding: 18 }}>
            <div className="panel-header"><div><h2>Payouts</h2><span>What the institute paid you, with the proof. Due now: <strong>{inr(f.due)}</strong> (earned {inr(f.earned)} − paid {inr(f.paidOut)}).</span></div><Downloads list="payouts" /></div>
            <PayoutList payouts={payouts} />
          </div>
        )}

        {tab === 'fees' && (
          <div className="panel" style={{ padding: 18 }}>
            <div className="panel-header"><div><h2>Fee structure</h2><span>The course fees the institute shared with you for your students.</span></div></div>
            {feeSheet ? <FeeSheetView partnerId={partner.id} sheet={feeSheet} /> : <p className="section-hint">The institute has not shared a fee structure with you yet.</p>}
          </div>
        )}

        {tab === 'links' && (
          <div className="panel" style={{ padding: 18 }}>
            <div className="panel-header"><div><h2>My links &amp; QR codes</h2><span>Share these links, or print the QR codes. Everyone who fills them in reaches the institute as your lead, and counts as your student once registered (also straight from the registration form).</span></div></div>
            <ReferLinks code={partner.refCode} notify={setToast} />
          </div>
        )}
      </main>
      {toast && <div className="pp-toast" role="status" style={{ position: 'fixed', bottom: 20, left: '50%', transform: 'translateX(-50%)', background: '#10186a', color: '#fff', padding: '10px 18px', borderRadius: 999, fontWeight: 700, zIndex: 50 }}>{toast}</div>}
      {adding && <AddLead onClose={() => setAdding(false)} />}
      {uploading && <UploadLeads onClose={() => setUploading(false)} />}
      {history && <LeadHistory lead={history} onClose={() => setHistory(null)} />}
    </div>
  )
}

function AddLead({ onClose }: { onClose: () => void }) {
  const router = useNavRouter()
  const [f, setF] = useState({ name: '', phone: '', email: '', course: '', qualification: '', location: '', remarks: '' })
  const [err, setErr] = useState('')
  const [done, setDone] = useState(0)
  const [pending, start] = useTransition()
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value })
  return (
    <Modal title="Add a lead" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); start(async () => {
        const r = await partnerAddLeadAction(f)
        if (!r.ok) return setErr(r.error)
        setErr(''); setDone((n) => n + 1); setF({ name: '', phone: '', email: '', course: '', qualification: '', location: '', remarks: '' }); router.refresh()
      }) }}>
        {done > 0 && <p className="section-hint text-green" style={{ marginTop: 0 }}>{done} lead{done === 1 ? '' : 's'} sent. Add another, or close.</p>}
        <div className="wl-form">
          <label className="wide">Name<span className="required-mark">*</span><input required value={f.name} onChange={set('name')} /></label>
          <label>Phone<span className="required-mark">*</span><PhoneInput required value={f.phone} onChange={(v) => setF({ ...f, phone: v })} /></label>
          <label>E-mail<input type="email" value={f.email} onChange={set('email')} /></label>
          <label>Course interested in<input value={f.course} onChange={set('course')} placeholder="e.g. AutoCAD" /></label>
          <label>Qualification<input value={f.qualification} onChange={set('qualification')} placeholder="e.g. 12th, B.Tech" /></label>
          <label className="wide">Location<input value={f.location} onChange={set('location')} /></label>
          <label className="wide">Remarks<textarea rows={2} value={f.remarks} onChange={set('remarks')} placeholder="Anything the institute should know" /></label>
        </div>
        <Err msg={err} />
        <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Close</button><button className="button primary" disabled={pending}>{pending ? 'Sending…' : 'Send lead'}</button></div>
      </form>
    </Modal>
  )
}

type Report = { checkOnly: boolean; total: number; created: number; skipped: number; rejects: { line: number; name: string; reason: string }[] }
function UploadLeads({ onClose }: { onClose: () => void }) {
  const router = useNavRouter()
  const [file, setFile] = useState<File | null>(null)
  const [rep, setRep] = useState<Report | null>(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const send = async (check: boolean) => {
    if (!file) return setErr('Choose the filled-in sheet')
    setBusy(true); setErr('')
    const fd = new FormData(); fd.set('file', file); if (check) fd.set('check', '1')
    const r = await fetch('/api/partner/upload', { method: 'POST', body: fd }).then((x) => x.json()).catch(() => ({ ok: false, error: 'Upload failed: check the connection' }))
    setBusy(false)
    if (!r.ok) { setRep(null); return setErr(r.error) }
    setRep(r.report); if (!check) router.refresh()
  }
  return (
    <Modal title="Upload leads from a sheet" onClose={onClose} wide>
      <ol className="pp-steps"><li>Download the sample sheet (Excel, with a course list).</li><li>Fill one row per person: Name and Phone are required.</li><li>Choose the file, check it, then upload.</li></ol>
      <div className="row-actions" style={{ marginBottom: 12 }}><a className="button secondary" href="/api/partner/sample" download><Download size={15} /> Sample (.xlsx)</a><a className="filter-button" href="/api/partner/sample?format=csv" download>CSV</a></div>
      <label className="bu-file"><FileUp size={22} /><span>{file ? <strong>{file.name}</strong> : 'Choose the filled-in sheet (.xlsx or .csv)'}</span><input type="file" accept=".xlsx,.csv" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setRep(null) }} /></label>
      {rep && <div className={`bu-report ${rep.rejects.length ? 'warn' : 'good'}`}>
        <strong>{rep.checkOnly ? 'Checked — nothing sent yet' : 'Sent'}</strong>
        <span>{rep.total} rows · {rep.created} {rep.checkOnly ? 'ready' : 'sent'} · {rep.skipped} already sent before · {rep.rejects.length} with problems</span>
        {rep.rejects.length > 0 && <div className="table-scroll" style={{ maxHeight: 220 }}><table style={{ minWidth: 0 }}><thead><tr><th>Line</th><th>Name</th><th>Problem</th></tr></thead>
          <tbody>{rep.rejects.map((x) => <tr key={x.line}><td>{x.line}</td><td>{x.name || '—'}</td><td className="text-red">{x.reason}</td></tr>)}</tbody></table></div>}
      </div>}
      <Err msg={err} />
      <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Close</button><button type="button" className="button secondary" disabled={!file || busy} onClick={() => send(true)}>Check file</button>
        {rep?.checkOnly && rep.created > 0 && <button type="button" className="button primary" disabled={busy} onClick={() => send(false)}>Send {rep.created} lead{rep.created === 1 ? '' : 's'}</button>}</div>
    </Modal>
  )
}

function LeadHistory({ lead, onClose }: { lead: B2bLeadRow; onClose: () => void }) {
  const [rows, setRows] = useState<{ at: string; status: string | null; nextFollowUp: string | null; note: string | null }[] | null>(null)
  useEffect(() => { partnerTimelineAction(lead.id).then((r) => setRows(r.ok ? r.data ?? [] : [])) }, [lead.id])
  return (
    <Modal title={`${lead.name} — follow-ups`} onClose={onClose}>
      {!rows ? <p className="section-hint">Loading…</p> : !rows.length ? <p className="section-hint">No follow-ups yet.</p> : (
        <ul className="pp-timeline">{rows.map((r, i) => <li key={i}><CalendarClock size={14} /><div><strong>{STATUS[r.status ?? ''] ?? r.status ?? 'Update'}</strong><span>{new Date(r.at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}{r.nextFollowUp ? ` · next follow-up ${day(r.nextFollowUp)}` : ''}</span>{r.note && <p>{r.note}</p>}</div></li>)}</ul>
      )}
      <div className="modal-actions"><button type="button" className="button primary" onClick={onClose}>Close</button></div>
    </Modal>
  )
}

/** Download one of the partner's own lists (Excel, CSV or PDF). */
function Downloads({ list }: { list: 'leads' | 'students' | 'payouts' }) {
  return (
    <div className="pp-dl" role="group" aria-label="Download">
      <Download size={14} />
      {(['xlsx', 'csv', 'pdf'] as const).map((f) => <a key={f} href={`/api/partner/export?list=${list}&format=${f}`} download>{f === 'xlsx' ? 'Excel' : f.toUpperCase()}</a>)}
    </div>
  )
}
