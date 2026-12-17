'use client'
// College Leads: people from colleges, with their college, site and quiz result. A college's site is added here (Add site);
// each lead is also on Leads, where it shows the same college and site. Built as Web Leads is.
import { useEffect, useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { Eye, ExternalLink, Globe, Pencil, PhoneCall, Plus, School, Search, Send, Trash2, UserPlus } from 'lucide-react'
import { addCollegeLeadAction, assignCollegeLeadAction, deleteCollegeLeadAction, editCollegeLeadAction, listCollegeLeadsAction, saveCollegeSiteAction } from '@/app/campus-actions'
import { queryAllEnquiriesAction } from '@/app/actions'
import { ExportButton } from '@/components/export-button'
import { LeadFollowUpForm, LeadForm, type EnquiryRow } from '@/components/enquiries-panel'
import { Err, Modal } from '@/components/modal'
import { UploadButton } from '@/components/upload-button'
import { storedSize, storeSize } from '@/components/use-paged-list'
import { PAGE_SIZES } from '@/lib/list-query'
import type { Catalogs } from '@/modules/catalog/service'
import type { CollegeLeadRow, CollegeSite } from '@/modules/college-leads/service'
import { isMobile } from '@/modules/people/phone'
import { useSelection } from '@/components/use-selection'
import { SelectAllTh, SelectTd } from '@/components/bulk-bar'
import { SimpleBulk, useBulkAllowed } from '@/components/list-bulk'
import { bulkDeleteCollegeLeadsAction } from '@/app/bulk-actions'
import { dateFormat } from '@/lib/date-format'

const fmtDMYHIst = dateFormat({ day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })
const fmtDMYIst = dateFormat({ day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })
const fmtHIst = dateFormat({ hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })

type Branch = { id: string; code: string; name: string }
const SOURCES: Record<string, string> = { quiz: 'Quiz', event: 'Seminar sign-up', signup: 'Open link', manual: 'Added by hand', upload: 'Upload' }
const MATCHED: Record<string, string> = { college: 'by its college', website: 'by its website', location: 'by place', event: 'by the event', manual: 'chosen by hand' }
const fmtTime = (iso: string) => fmtDMYHIst(new Date(iso))
const fmtDate = (iso: string) => fmtDMYIst(new Date(iso))
const fmtClock = (iso: string) => fmtHIst(new Date(iso))
const pct = (r: CollegeLeadRow) => (r.quizTotal ? Math.round(((r.quizScore ?? 0) * 100) / r.quizTotal) : 0)

export function CollegeLeadsPanel({ rows, total, sites, branches, canAdd, canAssign, canEdit, canDelete, canOpenLead, canEditLead, catalogs, notify }: {
  rows: CollegeLeadRow[]; total: number; sites: CollegeSite[]; branches: Branch[]; canAdd: boolean; canAssign: boolean; canEdit: boolean; canDelete: boolean; canOpenLead: boolean; canEditLead: boolean; catalogs: Catalogs; notify: (m: string) => void
}) {
  const [data, setData] = useState({ rows, total, sites })
  const [college, setCollege] = useState('')
  const [source, setSource] = useState('')
  const [quiz, setQuiz] = useState('')
  const [state, setState] = useState('')
  const [q, setQ] = useState('')
  const [loading, startLoad] = useTransition()
  const [pending, start] = useTransition()
  const [open, setOpen] = useState<{ row: CollegeLeadRow; mode: 'view' | 'edit' | 'delete' } | null>(null)
  const [site, setSite] = useState<CollegeSite | 'new' | null>(null)
  const [adding, setAdding] = useState(false)
  const [lead, setLead] = useState<{ row: EnquiryRow; mode: 'edit' | 'follow' } | null>(null)
  const [size, setSize] = useState(25)
  useEffect(() => { setSize(storedSize()) }, [])
  const filters = JSON.stringify([college, source, quiz, state, q.trim()])
  const shown = useRef(filters)
  const seq = useRef(0)
  const load = (offset = 0, n = size) => startLoad(async () => {
    const my = ++seq.current
    try {
      const r = await listCollegeLeadsAction({ college: college || undefined, source: source || undefined, quiz: quiz || undefined, state: state || undefined, q: q.trim() || undefined, offset, size: n })
      if (my !== seq.current) return
      if (!r.ok) return notify(r.error)
      setData((cur) => ({ rows: offset ? [...cur.rows, ...r.data!.rows.filter((x) => !cur.rows.some((c) => c.id === x.id))] : r.data!.rows, total: r.data!.total, sites: r.data!.sites }))
    } catch { notify('Could not load the college leads. Check the connection and try again.') }
  })
  useEffect(() => {
    if (shown.current === filters) return
    const t = setTimeout(() => { shown.current = filters; load(0) }, 300)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters])
  const openLead = (r: CollegeLeadRow, mode: 'edit' | 'follow') => start(async () => {
    const res = await queryAllEnquiriesAction({ q: r.enquiryNo! }, 0)
    const row = res.ok ? (res.data!.rows as unknown as EnquiryRow[]).find((x) => x.enquiryNo === r.enquiryNo) : null
    if (!row) return notify(res.ok ? `Lead ${r.enquiryNo} was not found` : res.error)
    setLead({ row, mode })
  })
  const waiting = data.rows.filter((r) => !r.branchId).length
  const withLeads = data.sites.filter((s) => s.total > 0 || s.siteHost)
  // ticking rows for a bulk action: export, delete (one already a lead is not deleted here)
  const canExportPicked = useBulkAllowed('college-leads')
  const picks = useBulkAllowed('college-leads', canDelete)
  const sel = useSelection(data.rows, (r) => r.id, filters, (r) => canExportPicked || !r.enquiryNo)
  return (
    <section className="page-container table-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Events / College Leads</p><h1>College Leads</h1>
          <p className="subheading">People from colleges: quiz and seminar sign-ups, the open sign-up link and leads added by hand. Each goes to its branch and is also on Leads, showing the same college and site.</p>
        </div>
        {canAdd && <div className="row-actions"><button type="button" className="button secondary" onClick={() => setSite('new')}><Globe size={15} /> Add site</button><button type="button" className="button primary" onClick={() => setAdding(true)}><Plus size={15} /> Add lead</button></div>}
      </div>

      {withLeads.length > 0 && (
        <div className="panel" style={{ padding: 14, marginBottom: 16 }}>
          <p className="section-hint" style={{ margin: '0 0 10px' }}>Colleges &amp; sites ({withLeads.length}){waiting > 0 ? ` · ${waiting} lead${waiting === 1 ? '' : 's'} on this page waiting for a branch` : ''}</p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {withLeads.map((s) => (
              <span key={s.id} style={{ display: 'inline-flex', gap: 2 }}>
                <button type="button" className={`filter-button${college === s.id ? ' active' : ''}`} aria-pressed={college === s.id} onClick={() => setCollege(college === s.id ? '' : s.id)} title={s.branchName ? `Goes to ${s.branchName}` : 'No branch set: its leads find one by place, or wait for head office'}>
                  {s.siteHost ? <Globe size={13} /> : <School size={13} />} {s.siteHost ?? s.name} · {s.total}{s.quiz ? ` (${s.quiz} quiz)` : ''}{s.branchName ? ` → ${s.branchName}` : s.waiting ? ` (${s.waiting} waiting)` : ''}
                </button>
                {s.editable && <button type="button" className="filter-button icon-only" aria-label={`Change ${s.name}`} title={`Change ${s.name}`} onClick={() => setSite(s)}><Pencil size={13} /></button>}
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="panel table-panel">
        <div className="table-toolbar">
          <label className="table-search"><Search size={15} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, phone, e-mail, college or site…" aria-label="Search college leads" /></label>
          <div className="toolbar-controls">
            {data.sites.length > 1 && <select className={`toolbar-select${college ? ' is-set' : ''}`} value={college} onChange={(e) => setCollege(e.target.value)} aria-label="College"><option value="">All colleges</option>{data.sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>}
            <select className={`toolbar-select${source ? ' is-set' : ''}`} value={source} onChange={(e) => setSource(e.target.value)} aria-label="Came from"><option value="">Came from: all</option>{Object.entries(SOURCES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            <select className={`toolbar-select${quiz ? ' is-set' : ''}`} value={quiz} onChange={(e) => setQuiz(e.target.value)} aria-label="Quiz"><option value="">Quiz: all</option><option value="taken">Took the quiz</option><option value="passed">Passed</option><option value="failed">Did not pass</option></select>
            <select className={`toolbar-select${state ? ' is-set' : ''}`} value={state} onChange={(e) => setState(e.target.value)} aria-label="State"><option value="">All</option>{canAssign && <option value="waiting">Waiting for a branch</option>}<option value="placed">Made a lead</option><option value="problem">Not made a lead</option></select>
            <UploadButton kinds={['college_leads']} /><ExportButton list="college-leads" query={{ q: q.trim() || undefined, f: { college, source, quiz, state } }} />
          </div>
        </div>
        {picks && <SimpleBulk sel={sel} noun={sel.count === 1 ? 'college lead' : 'college leads'} exportList={canExportPicked ? 'college-leads' : undefined} query={{ q: q.trim() || undefined, f: { college, source, quiz, state } }}
          label={(id) => data.rows.find((r) => r.id === id)?.name ?? ''} notify={notify} onDone={() => load(0)}
          del={canDelete ? { text: 'Spam and duplicates are deleted. One that is already a Lead is not deleted and is named afterwards.', run: bulkDeleteCollegeLeadsAction } : undefined} />}
        <div className="table-scroll"><table>
          <thead><tr>{picks && <SelectAllTh sel={sel} />}<th>Received</th><th>Name</th><th>College &amp; site</th><th>Quiz score</th><th>Result</th><th>Came from</th><th>Branch &amp; lead</th><th style={{ textAlign: 'right' }}>Actions</th></tr></thead>
          <tbody>
            {data.rows.map((r) => (
              <tr key={r.id} className={sel.isOn(r.id) ? 'row-picked' : undefined}>
                {picks && <SelectTd sel={sel} id={r.id} label={r.name} disabled={!sel.canPick(r)} />}
                <td style={{ whiteSpace: 'nowrap' }}>{fmtDate(r.createdAt)}<small style={{ display: 'block' }}>{fmtClock(r.createdAt)}</small></td>
                <td><strong>{r.name}</strong><small style={{ display: 'block' }}>{r.phone ?? '—'}</small>{r.email && <small style={{ display: 'block' }}>{r.email}</small>}{(r.course || r.department || r.yearOfStudy) && <small style={{ display: 'block' }}>{[r.course ?? r.department, r.yearOfStudy].filter(Boolean).join(' · ')}</small>}</td>
                <td>{r.collegeName ?? '—'}{r.siteHost && <span style={{ display: 'block', marginTop: 3 }}><a className="wl-site" href={r.sourceUrl ?? `https://${r.siteHost}`} target="_blank" rel="noreferrer noopener" title={r.sourceUrl ?? r.siteHost}><Globe size={12} /> {r.siteHost}</a></span>}</td>
                <td>{r.quizTotal != null ? <span className="cl-score">{r.quizScore} / {r.quizTotal}<small style={{ display: 'block', fontWeight: 500 }}>{pct(r)}%</small></span> : '—'}</td>
                <td>{r.quizPassed == null ? '—' : r.quizPassed ? <span className="status-badge status-green"><span className="status-dot" />Passed</span> : <span className="status-badge status-red"><span className="status-dot" />Not passed</span>}</td>
                <td>{SOURCES[r.source]}{r.eventTitle && <small className="cl-event">{r.eventId ? <Link href={`/events/${r.eventId}`} title={r.eventTitle}>{r.eventTitle}</Link> : r.eventTitle}</small>}</td>
                <td>
                  {r.branchName ? <strong style={{ display: 'block', whiteSpace: 'normal', maxWidth: 130 }} title={MATCHED[r.matchedBy ?? ''] ?? ''}>{r.branchName}</strong> : <span className="status-badge status-amber"><span className="status-dot" />Waiting</span>}
                  {r.enquiryNo ? (canOpenLead ? <Link href={`/enquiries/update?q=${encodeURIComponent(r.enquiryNo)}`} className="id-text">{r.enquiryNo}</Link> : <span className="id-text">{r.enquiryNo}</span>)
                    : !isMobile(r.phone) ? <span className="status-badge status-red" title="Without a valid mobile number it cannot be made a lead. Correct the number (Edit) or contact them from the details."><span className="status-dot" />No valid mobile</span>
                    : r.problem ? <span className="status-badge status-red" title={r.problem}><span className="status-dot" />Not made a lead</span> : null}
                </td>
                <td><div className="row-actions" style={{ justifyContent: 'flex-end' }}>
                  <button type="button" className="filter-button icon-only" title="View every detail" aria-label={`View ${r.name}`} onClick={() => setOpen({ row: r, mode: 'view' })}><Eye size={15} /></button>
                  {r.enquiryNo
                    ? canEditLead && <button type="button" className="filter-button icon-only" title="Edit the lead" aria-label={`Edit ${r.name}`} disabled={pending} onClick={() => openLead(r, 'edit')}><Pencil size={15} /></button>
                    : canEdit && <button type="button" className="filter-button icon-only" title="Edit as it arrived" aria-label={`Edit ${r.name}`} onClick={() => setOpen({ row: r, mode: 'edit' })}><Pencil size={15} /></button>}
                  {r.enquiryNo && canEditLead && <button type="button" className="filter-button icon-only" title="Follow up: the call and what was said" aria-label={`Follow up ${r.name}`} disabled={pending} onClick={() => openLead(r, 'follow')}><PhoneCall size={15} /></button>}
                  {!r.enquiryNo && canAssign && isMobile(r.phone) && (!r.branchId || r.problem) && <button type="button" className="filter-button icon-only wl-go" title="Send to Leads: choose the branch it goes to" aria-label={`Send ${r.name} to leads`} onClick={() => setOpen({ row: r, mode: 'view' })}><UserPlus size={15} /></button>}
                </div></td>
              </tr>
            ))}
            {!data.rows.length && <tr><td colSpan={picks ? 9 : 8} style={{ textAlign: 'center', padding: 28, color: '#8b98aa' }}>{loading ? 'Loading…' : 'No college leads yet. They arrive from seminars with “Make them College Leads” ticked, from the open sign-up link, or from Add lead.'}</td></tr>}
          </tbody>
        </table></div>
        {data.rows.length < data.total && <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 12, padding: 14 }}>
          <label className="pager-size">Rows<select value={size} aria-label="Rows to show at a time" onChange={(e) => { const n = Number(e.target.value); setSize(n); storeSize(n) }}>{PAGE_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
          <button type="button" className="button secondary" disabled={loading} onClick={() => load(data.rows.length)}>{loading ? 'Loading…' : `Show more (${data.total - data.rows.length} left)`}</button>
        </div>}
      </div>

      {open?.mode === 'view' && <ViewModal r={open.row} branches={branches} canAssign={canAssign} canEdit={canEdit} canDelete={canDelete} canOpenLead={canOpenLead} notify={notify} onSent={() => { setOpen(null); load(0) }} onEdit={() => setOpen({ row: open.row, mode: 'edit' })} onDelete={() => setOpen({ row: open.row, mode: 'delete' })} onClose={() => setOpen(null)} />}
      {open?.mode === 'edit' && <EditModal r={open.row} notify={notify} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); load(0) }} />}
      {open?.mode === 'delete' && <DeleteModal r={open.row} notify={notify} onClose={() => setOpen(null)} onDone={() => { setOpen(null); load(0) }} />}
      {site && <SiteModal site={site === 'new' ? null : site} branches={branches} canPickBranch={canAssign} notify={notify} onClose={() => setSite(null)} onDone={() => { setSite(null); load(0) }} />}
      {adding && <AddModal sites={data.sites} branches={branches} canPickBranch={canAssign} notify={notify} onClose={() => setAdding(false)} onDone={() => { setAdding(false); load(0) }} />}
      {lead?.mode === 'edit' && <LeadForm row={lead.row} catalogs={catalogs} onClose={() => setLead(null)} onDone={(m) => { setLead(null); notify(m); load(0) }} />}
      {lead?.mode === 'follow' && <LeadFollowUpForm row={lead.row} onClose={() => setLead(null)} onDone={(m) => { setLead(null); notify(m); load(0) }} />}
    </section>
  )
}

function ViewModal({ r, branches, canAssign, canEdit, canDelete, canOpenLead, notify, onSent, onEdit, onDelete, onClose }: { r: CollegeLeadRow; branches: Branch[]; canAssign: boolean; canEdit: boolean; canDelete: boolean; canOpenLead: boolean; notify: (m: string) => void; onSent: () => void; onEdit: () => void; onDelete: () => void; onClose: () => void }) {
  const [pick, setPick] = useState('')
  const [pending, start] = useTransition()
  const facts: [string, React.ReactNode][] = [
    ['Received', fmtTime(r.createdAt)], ['Name', r.name], ['Phone', r.phone ?? '—'], ['E-mail', r.email ?? '—'], ['College', r.collegeName ?? '—'],
    ['Site', r.siteHost ? <a key="s" href={r.sourceUrl ?? `https://${r.siteHost}`} target="_blank" rel="noreferrer noopener" className="wl-url">{r.siteHost} <ExternalLink size={11} /></a> : '—'],
    ['Came from', `${SOURCES[r.source]}${r.eventTitle ? `: ${r.eventTitle}` : ''}`], ['Quiz', r.quizTotal != null ? `${r.quizScore} / ${r.quizTotal} (${pct(r)}%)${r.quizPassed ? ', passed' : ', not passed'}` : '—'],
    ['Course', r.course ?? '—'], ['Department', r.department ?? '—'], ['Year', r.yearOfStudy ?? '—'], ['Place', r.location ?? '—'],
    ['Branch', r.branchName ? `${r.branchName} (${MATCHED[r.matchedBy ?? ''] ?? 'set'})` : 'Not set yet: waiting for head office'],
    ['Lead', r.enquiryNo ? (canOpenLead ? <Link key="l" href={`/enquiries/update?q=${encodeURIComponent(r.enquiryNo)}`} className="id-text">{r.enquiryNo}</Link> : r.enquiryNo) : 'Not a lead yet'],
  ]
  const canSend = canAssign && !r.enquiryNo && isMobile(r.phone) && (!r.branchId || !!r.problem)
  const send = () => start(async () => {
    const res = await assignCollegeLeadAction(r.id, pick)
    const to = branches.find((b) => b.id === pick)?.name ?? 'the branch'
    notify(!res.ok ? res.error : res.data?.problem ? `${r.name} sent to ${to}, but: ${res.data.problem}` : res.data?.existing ? `${r.name} is already a lead in ${to}: this was added to it` : `${r.name} is now a lead in ${to}`)
    if (res.ok) onSent()
  })
  return (
    <Modal title={`College lead — ${r.name}`} onClose={onClose}>
      <dl className="wl-facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      {r.message && <div className="wl-message"><strong>Remarks</strong><p>{r.message}</p></div>}
      {r.problem && <p className="section-hint" style={{ color: '#b91c1c' }}>{r.problem}</p>}
      {canSend && <div className="wl-send">
        <label>Send to branch<select value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Branch"><option value="">Choose the branch…</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.code} — {b.name}</option>)}</select></label>
        <button type="button" className="button primary" disabled={pending || !pick} onClick={send}><Send size={14} /> {pending ? 'Sending…' : 'Send — make it a lead'}</button>
        <small className="reg-note">It becomes a lead in that branch, ready to call. Set a branch on the college (Add site / change) and its next leads go there by themselves.</small>
      </div>}
      {!isMobile(r.phone) && !r.enquiryNo && <p className="section-hint">No valid mobile number, so it cannot become a lead until the number is corrected (Edit).</p>}
      <div className="modal-actions">
        {canEdit && <button type="button" className="button secondary" onClick={onEdit}><Pencil size={14} /> Edit</button>}
        {canDelete && !r.enquiryNo && <button type="button" className="button secondary wl-danger" onClick={onDelete}><Trash2 size={14} /> Delete</button>}
        <button type="button" className="button primary" onClick={onClose}>Close</button>
      </div>
    </Modal>
  )
}

function SiteModal({ site, branches, canPickBranch, notify, onClose, onDone }: { site: CollegeSite | null; branches: Branch[]; canPickBranch: boolean; notify: (m: string) => void; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ name: site?.name ?? '', website: site?.siteHost ?? site?.website ?? '', city: site?.city ?? '', branchId: site?.branchId ?? '' })
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  return (
    <Modal title={site ? `Change — ${site.name}` : 'Add a college site'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); start(async () => {
        const r = await saveCollegeSiteAction(site?.id ?? null, f)
        if (!r.ok) return setErr(r.error)
        notify(r.data!.claimed ? `Saved: ${r.data!.claimed} waiting lead${r.data!.claimed === 1 ? '' : 's'} sent to its branch` : 'College site saved')
        onDone()
      }) }}>
        <p className="section-hint">The site shows on each of this college’s leads, here and on Leads.{canPickBranch ? ' Give it a branch and its leads go straight there.' : ''}</p>
        <div className="wl-form">
          <label className="wide">College name<span className="required-mark">*</span><input required maxLength={200} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
          <label>Website<input maxLength={500} value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} placeholder="abccollege.edu.in" /></label>
          <label>City<input maxLength={100} value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} /></label>
          {canPickBranch && <label className="wide">Branch for its leads<select value={f.branchId} onChange={(e) => setF({ ...f, branchId: e.target.value })}><option value="">Find by place, or wait for head office</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.code} — {b.name}</option>)}</select></label>}
        </div>
        <Err msg={err} />
        <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={pending}>{pending ? 'Saving…' : 'Save'}</button></div>
      </form>
    </Modal>
  )
}

function AddModal({ sites, branches, canPickBranch, notify, onClose, onDone }: { sites: CollegeSite[]; branches: Branch[]; canPickBranch: boolean; notify: (m: string) => void; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ collegeId: '', collegeName: '', name: '', phone: '', email: '', course: '', department: '', yearOfStudy: '', location: '', message: '', branchId: '' })
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  const field = (k: keyof typeof f, label: string, required = false) => <label>{label}{required && <span className="required-mark">*</span>}<input required={required} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>
  return (
    <Modal title="Add a college lead" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); start(async () => {
        const r = await addCollegeLeadAction(f)
        if (!r.ok) return setErr(r.error)
        notify(r.data!.status === 'placed' ? `${f.name} added, and is now a Lead` : r.data!.status === 'added_to_existing' ? `${f.name} added: already a Lead, so this was noted on it` : r.data!.status === 'waiting' ? `${f.name} added: waiting for a branch` : `${f.name} added, but could not be made a Lead yet`)
        onDone()
      }) }}>
        <div className="wl-form">
          <label className="wide">College<span className="required-mark">*</span><select value={f.collegeId} onChange={(e) => setF({ ...f, collegeId: e.target.value })}><option value="">Another college (write its name below)</option>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}{s.siteHost ? ` (${s.siteHost})` : ''}</option>)}</select></label>
          {!f.collegeId && <label className="wide">College name<span className="required-mark">*</span><input required maxLength={200} value={f.collegeName} onChange={(e) => setF({ ...f, collegeName: e.target.value })} /></label>}
          {field('name', 'Name', true)}{field('phone', 'Phone')}{field('email', 'E-mail')}{field('course', 'Course')}{field('department', 'Department')}{field('yearOfStudy', 'Year / semester')}{field('location', 'Place')}
          {canPickBranch && <label>Branch<select value={f.branchId} onChange={(e) => setF({ ...f, branchId: e.target.value })}><option value="">Find by college or place</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.code} — {b.name}</option>)}</select></label>}
          <label className="wide">Remarks<textarea rows={2} maxLength={2000} value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} /></label>
        </div>
        <Err msg={err} />
        <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={pending}>{pending ? 'Adding…' : 'Add lead'}</button></div>
      </form>
    </Modal>
  )
}

function EditModal({ r, onClose, onSaved, notify }: { r: CollegeLeadRow; onClose: () => void; onSaved: () => void; notify: (m: string) => void }) {
  const [f, setF] = useState({ name: r.name, phone: r.phone ?? '', email: r.email ?? '', course: r.course ?? '', department: r.department ?? '', yearOfStudy: r.yearOfStudy ?? '', location: r.location ?? '' })
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  const field = (k: keyof typeof f, label: string) => <label>{label}<input value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>
  return (
    <Modal title={`Edit college lead — ${r.name}`} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); start(async () => {
        const res = await editCollegeLeadAction({ id: r.id, ...f })
        if (!res.ok) return setErr(res.error)
        notify(res.data?.isLead ? 'Saved. It is already a lead: change the lead itself in Enquiry Update.' : 'College lead saved')
        onSaved()
      }) }}>
        <div className="wl-form">{field('name', 'Name')}{field('phone', 'Phone')}{field('email', 'E-mail')}{field('course', 'Course')}{field('department', 'Department')}{field('yearOfStudy', 'Year / semester')}{field('location', 'Place')}</div>
        <Err msg={err} />
        <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={pending}>{pending ? 'Saving…' : 'Save'}</button></div>
      </form>
    </Modal>
  )
}

function DeleteModal({ r, onClose, onDone, notify }: { r: CollegeLeadRow; onClose: () => void; onDone: () => void; notify: (m: string) => void }) {
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  return (
    <Modal title="Delete this college lead?" onClose={onClose}>
      <p className="section-hint">{r.name} · {r.phone ?? 'no phone'} · {r.collegeName ?? 'no college'}. Delete it only when it is spam or a duplicate; it cannot be brought back.</p>
      <Err msg={err} />
      <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Keep it</button><button type="button" className="button primary wl-danger-fill" disabled={pending} onClick={() => start(async () => { const res = await deleteCollegeLeadAction(r.id); if (!res.ok) return setErr(res.error); notify('College lead deleted'); onDone() })}>{pending ? 'Deleting…' : 'Delete'}</button></div>
    </Modal>
  )
}
