'use client'
// The certificate desk (Documents): one screen for two lists.
//   requests: every student, their joining date, course, fees (clear / due) and the certificate step they are at,
//             with the button for the next step: Request (branch staff) -> Approve (accounts) -> on to Issue Certificate.
//   issue:    students whose course is complete and whose request accounts approved -> Issue; the requests still
//             pending (waiting for accounts, or the course still running); and the issued ones.
// Filters and search live in the address, so a view can be bookmarked.
import { startTransition, useEffect, useState, useTransition } from 'react'
import { usePathname } from 'next/navigation'
import { AlertTriangle, Ban, CheckCircle2, FileBadge, Lock, Pencil, Printer, QrCode, RotateCcw, Search, Send, ShieldCheck, Wrench, X } from 'lucide-react'
import { certificateForEditAction, editCertificateAction, requestPrintingAction } from '@/app/actions'
import type { CertEdit } from '@/modules/certificates/edit'
import { approveCertificateAction, bulkIssueCertificatesAction, certificateDurationChoicesAction, certificateWordingAction, clearCertificateFeesAction, fixAndIssueCertificateAction, setVerifyPageModeAction, rejectCertificateAction, removeRecordAction, requestCertificateAction, revokeCertificateAction } from '@/app/actions'
import { DeleteButton } from '@/components/delete-button'
import { Stat } from '@/components/summary-cards'
import { Err, Modal } from '@/components/modal'
import { useNotify } from '@/components/panel-shell'
import type { CertDesk, CertDeskRow, CertStage } from '@/modules/certificates/documents'
import type { CertDurationChoices, CertDurationKey } from '@/modules/certificates/duration'
import { useNavRouter } from '@/components/nav-progress'
import { dateFormat } from '@/lib/date-format'

const fmtDMY = dateFormat({ day: 'numeric', month: 'short', year: 'numeric' })
const fmtDMHIst = dateFormat({ day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })

const inr = (paise: number) => '₹' + (paise / 100).toLocaleString('en-IN')
const day = (k: string | null) => (k ? fmtDMY(new Date(k.length > 10 ? k : `${k}T00:00:00`)) : '—')

const STAGE: Record<CertStage, { label: string; tone: string; what: string }> = {
  none: { label: 'Not requested', tone: 'slate', what: 'No certificate request yet.' },
  waiting: { label: 'Waiting for accounts', tone: 'amber', what: 'Requested; accounts must confirm the fees are clear.' },
  approved: { label: 'Approved by accounts', tone: 'blue', what: 'Fees confirmed clear; ready to issue once the course is complete.' },
  rejected: { label: 'Rejected', tone: 'red', what: 'The request was turned down; it can be requested again.' },
  issued: { label: 'Issued', tone: 'green', what: 'The certificate has been issued.' },
  revoked: { label: 'Revoked', tone: 'red', what: 'Head office revoked the certificate. The student no longer sees it; it can be requested and issued again (a new number).' },
}

export function CertificateDesk({ list, data: d, filters, can, showBranch, scanPage }: {
  list: 'requests' | 'issue'
  data: CertDesk
  filters: { q: string; stage: string; fee: string; period: string; from: string; to: string; course: string; dept: string }
  /** skipAccounts: head office / branch manager, who issue without waiting for accounts. revoke, fix: head office only
   *  (fix: sets the course end date, attendance and capstone project itself, and issues). */
  can: { request: boolean; clear: boolean; issue: boolean; reject?: boolean; skipAccounts: boolean; revoke?: boolean; fix?: boolean; /** head office: correct a printed (locked) one */ correctLocked?: boolean }
  showBranch: boolean
  /** head office: what a scanned certificate QR code shows */
  scanPage?: 'simple' | 'full'
}) {
  const router = useNavRouter()
  // amounts only with "See their fees" (otherwise the row says only whether fees are due)
  const hidden = d.feesHidden
  const due = (n: number) => (hidden ? 'Fees are' : `Fees of ${inr(n)} are`)
  const path = usePathname()
  const notify = useNotify()
  const [pending, start] = useTransition()
  // up to 300 students: the page arrives with the first 50 drawn (the screen's worth), the rest are drawn right after
  const [shown, setShown] = useState(50)
  useEffect(() => { startTransition(() => setShown(Infinity)) }, [])
  const [busy, setBusy] = useState<string | null>(null)
  const [rejecting, setRejecting] = useState<CertDeskRow | null>(null)
  const [revoking, setRevoking] = useState<CertDeskRow | null>(null)
  const [editing, setEditing] = useState<CertDeskRow | null>(null)
  const [issuing, setIssuing] = useState<CertDeskRow | null>(null) // Issue: which course length the certificate prints
  const [asking, setAsking] = useState<CertDeskRow | null>(null) // the request form: the course name and tools to print
  const [fixing, setFixing] = useState<CertDeskRow | null>(null) // head office: complete what is missing and issue
  const [picked, setPicked] = useState<Set<string>>(new Set()) // head office: students ticked for bulk issue
  const [bulk, setBulk] = useState(false)
  const pickable = can.fix ? d.rows.filter((r) => r.stage !== 'issued') : []
  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const allPicked = pickable.length > 0 && pickable.every((r) => picked.has(r.registrationId))
  const [q, setQ] = useState(filters.q)
  const go = (patch: Partial<typeof filters>) => {
    const next = { ...filters, ...patch }
    router.push(`${path}?${new URLSearchParams(Object.entries(next).filter(([, v]) => v))}`)
  }
  const act = (id: string, fn: () => Promise<{ ok: boolean; error?: string }>, done: string) => {
    setBusy(id)
    start(async () => {
      const res = await fn()
      setBusy(null)
      if (!res.ok) return notify(res.error ?? 'Could not save')
      notify(done)
      router.refresh()
    })
  }

  const isIssue = list === 'issue'
  // the cards: with a search, tab or filter on, what the list shows, with the number without any filter under it
  const card = (k: keyof NonNullable<CertDesk['cards']>['all']) => (d.cards ? { value: d.cards.filtered[k], of: d.cards.all[k] } : { value: d.counts[k] })
  const chips: [string, string, number][] = isIssue
    ? [['', 'All', d.total], ['ready', 'Ready to issue', d.counts.ready], ['pending', 'Pending', d.counts.pending], ['issued', 'Issued', d.counts.issued], ['revoked', 'Revoked', d.counts.revoked]]
    : [['', 'All', d.total], ['none', 'Not requested', d.counts.none], ['waiting', 'Waiting for accounts', d.counts.waiting], ['approved', 'Approved by accounts', d.counts.approved], ['issued', 'Issued', d.counts.issued], ['rejected', 'Rejected', d.counts.rejected]]

  return (
    <section className="page-container table-page col-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Documents / {isIssue ? 'Issue Certificate' : 'Certificate Requests'}</p>
          <h1>{isIssue ? 'Issue certificate' : 'Certificate requests'}</h1>
          <p className="subheading">{isIssue
            ? 'Students whose course is complete and whose certificate request accounts has approved: issue the certificate here. Pending requests (waiting for accounts, or the course still running) are listed too, and issued certificates stay listed for printing and verification.'
            : 'Every student with their joining date, course and fees. Step 1: request the certificate. Step 2: accounts approves when the fees are clear. Step 3: issue it from Issue Certificate once the course is complete.'}</p>
        </div>
      </div>

      <ol className="cd-steps" aria-label="How a certificate is given">
        <li className={!isIssue ? 'on' : ''}><Send size={15} /><div><strong>1. Request</strong><span>Branch staff ask for the student&apos;s certificate.</span></div></li>
        <li className={!isIssue ? 'on' : ''}><ShieldCheck size={15} /><div><strong>2. Accounts approves</strong><span>Accounts confirms nothing is due. Head office sees every approval.</span></div></li>
        <li className={isIssue ? 'on' : ''}><FileBadge size={15} /><div><strong>3. Issue</strong><span>When the course is complete, the certificate is issued and can be printed.</span></div></li>
      </ol>

      <div className="table-summary">
        {isIssue ? (<>
          <Stat {...card('ready')} tone="text-blue" label="Ready to issue" />
          <Stat {...card('pending')} tone="text-amber" label="Pending" />
          <Stat {...card('issued')} tone="text-green" label="Issued" />
          <Stat {...card('revoked')} label="Revoked" />
        </>) : (<>
          <Stat {...card('none')} label="Not requested yet" />
          <Stat {...card('waiting')} tone="text-amber" label="Waiting for accounts" />
          <Stat {...card('approved')} tone="text-blue" label="Approved by accounts" />
          <Stat {...card('issued')} tone="text-green" label="Issued" />
          <Stat {...card('due')} tone="text-red" label="Students with fees due" />
        </>)}
      </div>

      {!isIssue && (
        <div className="cd-tabs" role="tablist" aria-label="Course completion">
          {([['this', 'Completing this month', d.counts.thisMonth], ['next', 'Completing next month', d.counts.nextMonth], ['', 'All students', d.counts.all]] as [string, string, number][]).map(([v, l, n]) => (
            <button key={l} type="button" role="tab" aria-selected={filters.period === v} className={filters.period === v ? 'on' : ''} onClick={() => go({ period: v })}>{l}<b>{n}</b></button>
          ))}
        </div>
      )}

      <div className="panel col-filters">
        <div className="col-presets" role="group" aria-label="Show">{chips.map(([v, l, n]) => <button key={l} type="button" className={filters.stage === v ? 'on' : ''} onClick={() => go({ stage: v })}>{l} · {n}</button>)}</div>
        <div className="col-controls">
          <form onSubmit={(e) => { e.preventDefault(); go({ q }) }}><label>Search<span className="cd-search"><Search size={15} /><input value={q} placeholder="Name, phone or registration no." onChange={(e) => setQ(e.target.value)} /></span></label></form>
          <label>Fees<select value={filters.fee} onChange={(e) => go({ fee: e.target.value })}><option value="">All</option><option value="clear">Fees clear</option><option value="due">Fees due</option></select></label>
          <label>Course<select value={filters.course} onChange={(e) => go({ course: e.target.value })}><option value="">All courses</option>{d.options.courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}</select></label>
          <label>Department<select value={filters.dept} onChange={(e) => go({ dept: e.target.value })}><option value="">All departments</option>{d.options.departments.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label title="The date printed on the certificate; only issued certificates match">Issued from<input type="date" value={filters.from} max={filters.to || undefined} onChange={(e) => go({ from: e.target.value, ...(e.target.value && !filters.stage ? { stage: 'issued' } : {}) })} /></label>
          <label title="The date printed on the certificate; only issued certificates match">Issued to<input type="date" value={filters.to} min={filters.from || undefined} onChange={(e) => go({ to: e.target.value, ...(e.target.value && !filters.stage ? { stage: 'issued' } : {}) })} /></label>
          {(filters.course || filters.dept || filters.from || filters.to || filters.fee || filters.q) && <button type="button" className="filter-button" style={{ alignSelf: 'flex-end' }} onClick={() => { setQ(''); go({ q: '', fee: '', course: '', dept: '', from: '', to: '' }) }}>Clear filters</button>}
        </div>
      </div>

      {can.fix && scanPage && (
        <div className="panel" style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', fontSize: 13 }}>
            <QrCode size={16} />
            <span>When a certificate&apos;s QR code is scanned, show</span>
            <div className="col-presets" role="radiogroup" aria-label="Scanned certificate page">
              {([['simple', 'Issued only (no view / download)'], ['full', 'Issued + view / download certificate']] as const).map(([v, l]) => (
                <button key={v} type="button" role="radio" aria-checked={scanPage === v} className={scanPage === v ? 'on' : ''} disabled={pending}
                  onClick={() => scanPage !== v && act('scan', () => setVerifyPageModeAction(v), v === 'simple' ? 'Scanning now shows only that the certificate is issued' : 'Scanning now also offers the certificate to view and download')}>{l}</button>
              ))}
            </div>
          </div>
          {picked.size > 0 && (
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <strong>{picked.size} selected</strong>
              <button type="button" className="button primary small" disabled={pending} onClick={() => setBulk(true)}><FileBadge size={14} /> Issue certificates</button>
              <button type="button" className="filter-button" onClick={() => setPicked(new Set())}>Clear</button>
            </div>
          )}
        </div>
      )}

      <div className="panel table-panel">
        <div className="panel-header"><div><h2>{isIssue ? 'Ready, pending and issued certificates' : 'Students'}</h2><span>{d.rows.length < d.total ? `Showing ${d.rows.length} of ${d.total}. Search or filter to narrow.` : `${d.rows.length} student${d.rows.length === 1 ? '' : 's'}.`} Point at a status for what it means.</span></div></div>
        <div className="table-scroll"><table>
          <thead><tr>{can.fix && <th style={{ width: 34 }}><input type="checkbox" aria-label="Select all not issued" checked={allPicked} disabled={!pickable.length} onChange={() => setPicked(allPicked ? new Set() : new Set(pickable.map((r) => r.registrationId)))} style={{ width: 'auto' }} /></th>}<th>Student</th><th>Course</th>{showBranch && <th>Branch</th>}<th>Joined</th><th>Course ends</th><th>Days remaining</th><th>Fees</th><th>Certificate</th><th>Next step</th></tr></thead>
          <tbody>
            {d.rows.slice(0, shown).map((r) => {
              const s = STAGE[r.stage]
              const ready = r.stage === 'approved' && r.courseComplete
              return (
                <tr key={r.registrationId}>
                  {can.fix && <td>{r.stage !== 'issued' && <input type="checkbox" aria-label={`Select ${r.name}`} checked={picked.has(r.registrationId)} onChange={() => toggle(r.registrationId)} style={{ width: 'auto' }} />}</td>}
                  <td><strong>{r.name}</strong><small>{r.regNo} · {r.phone}</small></td>
                  <td className="cd-course">{r.course}{r.projectCertificate && <small className="cd-proj">+ Project certificate</small>}</td>
                  {showBranch && <td>{r.branch}</td>}
                  <td>{day(r.joined)}</td>
                  <td>{day(r.expectedEnd)}{r.courseComplete ? <small className="text-green">Complete</small> : <small>Running</small>}</td>
                  <td>{r.daysLeft == null ? <small>No end date</small>
                    : r.daysLeft <= 0 ? <span className="status-badge status-green"><span className="status-dot" />Completed{r.daysLeft < 0 ? ` ${-r.daysLeft} day${r.daysLeft === -1 ? '' : 's'} ago` : ' today'}</span>
                    : <span className={`status-badge status-${r.daysLeft <= 7 ? 'amber' : r.daysLeft <= 31 ? 'blue' : 'slate'}`}><span className="status-dot" />{r.daysLeft} day{r.daysLeft === 1 ? '' : 's'} left</span>}</td>
                  <td>{r.balance > 0
                    ? <span className="status-badge status-red" title={hidden ? 'Fees are due' : `Paid ${inr(r.paid)} of ${inr(r.totalFee)}`}><span className="status-dot" />{hidden ? 'Fees' : inr(r.balance)} due</span>
                    : <span className="status-badge status-green" title={hidden ? 'Fees are clear' : `Paid ${inr(r.paid)}`}><span className="status-dot" />Clear</span>}</td>
                  <td>
                    <span className={`status-badge status-${s.tone}`} title={s.what}><span className="status-dot" />{s.label}</span>
                    {r.requestedAt && r.stage !== 'issued' && <small>Requested {day(r.requestedAt)}{r.requestedBy ? ` by ${r.requestedBy}` : ''}</small>}
                    {r.clearedAt && r.stage !== 'issued' && <small>Accounts approved {day(r.clearedAt)}{r.clearedBy ? ` (${r.clearedBy})` : ''}</small>}
                    {r.stage === 'rejected' && r.rejectionReason && <small className="text-red">Reason: {r.rejectionReason}</small>}
                    {(r.certCourseTitle || r.certTools) && r.stage !== 'issued' && <small className="text-amber" title="Asked for with the request: printed instead of the course's own">Prints: {r.certCourseTitle ?? r.course}{r.certTools ? ` · ${r.certTools.join(', ')}` : ''}</small>}
                    {r.certNo && <small className={r.revoked ? 'text-red' : undefined}>{r.certNo} · {day(r.issuedAt)}{r.revoked ? ' · revoked' : ''}</small>}
                    {r.certNo && r.issuedBy && <small>Issued by {r.issuedBy}</small>}
                    {r.stage === 'issued' && <small className={r.printedAt ? 'text-green' : 'text-amber'}>{r.printedAt ? `Printed ${day(r.printedAt)}` : 'Not printed yet'}</small>}
                    {r.revoked && <small className="text-red" title={r.revoked.reason ?? ''}>Revoked {day(r.revoked.at)}{r.revoked.by ? ` by ${r.revoked.by}` : ''}{r.revoked.reason ? `: ${r.revoked.reason}` : ''}</small>}
                  </td>
                  <td>
                    <div className="row-actions">
                      {(r.stage === 'none' || r.stage === 'rejected') && (can.request
                        ? <span className="cd-req">
                            {/* asked for only when everything is done: fees, attendance, project, the course's time, the syllabus */}
                            <button className="button primary small" disabled={pending || r.blockers.length > 0} title={r.blockers.length ? `Not yet: ${r.blockers.join(' · ')}` : 'Ask for this student\'s certificate'} onClick={() => setAsking(r)}>Request certificate</button>
                            <Blockers list={r.blockers} title="Not ready yet" />
                          </span>
                        : <small>Branch staff request it</small>)}
                      {r.stage === 'waiting' && can.skipAccounts && r.balance <= 0 && r.courseComplete && !r.blockers.length
                        && <button className="button primary small" disabled={pending} title="No need to wait for accounts: the fees are clear and you approve it" onClick={() => setIssuing(r)}><FileBadge size={14} /> {busy === r.requestId ? 'Issuing…' : 'Issue certificate'}</button>}
                      {r.stage === 'waiting' && (can.clear
                        ? r.balance > 0
                          ? <small className="text-red">Collect {hidden ? 'the fees' : inr(r.balance)} first</small>
                          : <button className="button primary small" disabled={pending} onClick={() => act(r.requestId!, () => clearCertificateFeesAction(r.requestId!), `Approved: fees clear for ${r.name}`)}><CheckCircle2 size={14} /> {busy === r.requestId ? 'Approving…' : 'Approve (fees clear)'}</button>
                        : <small>Waiting for accounts</small>)}
                      {r.stage === 'approved' && (ready
                        ? can.issue
                          ? (r.blockers.length
                            ? <Blockers list={r.blockers} title="Can't issue yet" />
                            : <button className="button primary small" disabled={pending} onClick={() => setIssuing(r)}><FileBadge size={14} /> {busy === r.requestId ? 'Issuing…' : 'Issue certificate'}</button>)
                          : <small>Ready: a manager issues it</small>
                        : <small>Issue after the course ends</small>)}
                      {(r.stage === 'waiting' || r.stage === 'approved') && (can.reject ?? can.issue) && <button className="filter-button" disabled={pending} onClick={() => setRejecting(r)}><X size={14} /> Reject</button>}
                      {r.requestId && (r.stage === 'waiting' || r.stage === 'approved' || r.stage === 'rejected') && (can.issue || can.request) && <DeleteButton what={`Certificate request for ${r.name}`} run={() => removeRecordAction('cert_request', r.requestId!)} onDone={() => router.refresh()} />}
                      {r.stage === 'revoked' && (can.request
                        ? <button className="button primary small" disabled={pending || r.blockers.length > 0} title={r.blockers.length ? `Not yet: ${r.blockers.join(' · ')}` : 'Request a new certificate (a new number); then issue it as usual'} onClick={() => setAsking(r)}><RotateCcw size={14} /> Issue again</button>
                        : <small>The branch can request it again</small>)}
                      {can.fix && r.stage !== 'issued' && <button className="button secondary small" disabled={pending} title="Head office: set what is missing (course end date, attendance, project, syllabus), the course name and the issue date, then issue" onClick={() => setFixing(r)}><Wrench size={14} /> {r.blockers.length ? 'Complete & issue' : 'Issue (name / date)'}</button>}
                      {r.stage === 'issued' && !r.locked && can.issue && <button className="filter-button" disabled={pending} title="Not printed yet: correct the course name, tools, issue date, course dates or hours" onClick={() => setEditing(r)}><Pencil size={14} /> Edit</button>}
                      {r.stage === 'issued' && !r.printRequest && (can.request || can.issue) && <button className="button primary small" disabled={pending} title="Everything on it is right: send it to Print Certificates. This locks it, so nothing it prints can change after this (head office can still correct it)." onClick={() => { if (window.confirm(`Send certificate ${r.certNo} (${r.name}) to printing? It is locked after this: check the name, course and dates first.`)) act(r.certificateId!, () => requestPrintingAction(r.certificateId!), `Certificate ${r.certNo} sent to printing`) }}><Printer size={14} /> {busy === r.certificateId ? 'Sending…' : 'Request printing'}</button>}
                      {r.stage === 'issued' && r.printRequest && <span className={`status-badge ${r.printedAt ? 'status-green' : 'status-blue'}`} title={`Printing asked ${fmtDMHIst(new Date(r.printRequest.at))}${r.printRequest.by ? ` by ${r.printRequest.by}` : ''}${r.printedAt ? ' · printed' : ' · waiting in Print Certificates'}`}><Printer size={11} /> {r.printedAt ? 'Printed' : 'Sent to printing'}</span>}
                      {r.stage === 'issued' && r.locked && <span className="status-badge status-slate" title={can.correctLocked ? 'Printed or locked: head office can still correct it (print it again after)' : 'Printed or locked: head office can correct it, or revoke it and issue again'}><Lock size={11} /> Locked</span>}
                      {r.stage === 'issued' && r.locked && can.correctLocked && <button className="filter-button" disabled={pending} title="Head office: correct this printed certificate (same number and QR); print it again after" onClick={() => setEditing(r)}><Pencil size={14} /> Correct</button>}
                      {r.stage === 'issued' && can.revoke && <button className="filter-button" disabled={pending} title="Head office: the certificate stops being valid and the student no longer sees it" onClick={() => setRevoking(r)}><Ban size={14} /> Revoke</button>}
                      {r.verificationHash && <a className="filter-button" href={`/verify/${r.verificationHash}/certificate`} target="_blank" rel="noreferrer">{r.revoked ? 'View revoked' : 'Print / verify'}</a>}
                      {r.verificationHash && !r.revoked && r.projectCertificate && <a className="filter-button" href={`/verify/${r.verificationHash}/certificate?kind=project`} target="_blank" rel="noreferrer">Project certificate</a>}
                    </div>
                  </td>
                </tr>
              )
            })}
            {!d.rows.length && <tr><td colSpan={(showBranch ? 9 : 8) + (can.fix ? 1 : 0)} style={{ textAlign: 'center', padding: 28, color: '#8b98aa' }}>{isIssue ? 'No certificates here. Requests appear as soon as they are made, and can be issued once accounts approves and the course is complete.' : 'No students match.'}</td></tr>}
          </tbody>
        </table></div>
      </div>

      {revoking && <RevokeModal row={revoking} onClose={() => setRevoking(null)} onDone={() => { setRevoking(null); router.refresh() }} />}
      {editing && <EditCertModal row={editing} onClose={() => setEditing(null)} onDone={() => { setEditing(null); router.refresh() }} />}
      {rejecting && <RejectModal row={rejecting} onClose={() => setRejecting(null)} onDone={() => { setRejecting(null); router.refresh() }} />}
      {bulk && <BulkModal rows={d.rows.filter((r) => picked.has(r.registrationId))} onClose={() => setBulk(false)} onDone={(m) => { setBulk(false); setPicked(new Set()); notify(m); router.refresh() }} />}
      {fixing && <FixModal row={fixing} onClose={() => setFixing(null)} onDone={(m) => { setFixing(null); notify(m); router.refresh() }} />}
      {issuing && <IssueModal row={issuing} onClose={() => setIssuing(null)} onDone={(m) => { setIssuing(null); notify(m); router.refresh() }} />}
      {asking && <RequestModal row={asking} onClose={() => setAsking(null)} onDone={(m) => { setAsking(null); notify(m); router.refresh() }} />}
    </section>
  )
}

/** Head office revokes an issued certificate, with the reason (shown on its verify page). */
/** Corrects an issued certificate that is not printed (locked) yet. */
function EditCertModal({ row, onClose, onDone }: { row: CertDeskRow; onClose: () => void; onDone: () => void }) {
  const notify = useNotify()
  const [c, setC] = useState<CertEdit | null>(null)
  const [tools, setTools] = useState('')
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  useEffect(() => { certificateForEditAction(row.certificateId!).then((r) => { if (!r.ok) return setErr(r.error); setC(r.data!); setTools(r.data!.tools.join(', ')) }) }, [row.certificateId])
  const set = (p: Partial<CertEdit>) => setC((x) => (x ? { ...x, ...p } : x))
  return (
    <Modal title={`Edit certificate ${row.certNo} — ${row.name}`} onClose={onClose}>
      {!c && !err && <p className="section-hint">Loading…</p>}
      {c && (
        <form onSubmit={(e) => { e.preventDefault(); start(async () => {
          const res = await editCertificateAction(c.id, { courseTitle: c.courseTitle, tools: tools.split(',').map((t) => t.trim()).filter(Boolean), toolsLabel: c.toolsLabel === 'Modules' ? 'Modules' : 'Tools', issuedOn: c.issuedOn, joinedOn: c.joinedOn, endedOn: c.endedOn || null, hours: c.hours || null })
          if (!res.ok) return setErr(res.error)
          notify(`Certificate ${row.certNo} corrected`); onDone()
        }) }}>
          <p className="section-hint" style={{ margin: '-8px 0 14px' }}>{c.locked ? 'Already printed (locked): head office is correcting it. The number and the QR link stay the same; print it again after saving.' : 'Not printed yet, so it can still be corrected. The number and the QR link stay the same. Once printed (locked) only head office can correct it.'}</p>
          <div className="form-grid">
            <label style={{ gridColumn: '1 / -1' }}>Course name printed<span className="required-mark">*</span><input required minLength={2} maxLength={150} value={c.courseTitle} onChange={(e) => set({ courseTitle: e.target.value })} /></label>
            <label>Issue date<span className="required-mark">*</span><input type="date" required value={c.issuedOn} max={new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10)} onChange={(e) => set({ issuedOn: e.target.value })} /></label>
            <label>Hours<input type="number" min={1} max={10000} value={c.hours ?? ''} onChange={(e) => set({ hours: e.target.value ? Number(e.target.value) : null })} placeholder="Not printed" /></label>
            <label>Course from<span className="required-mark">*</span><input type="date" required value={c.joinedOn} onChange={(e) => set({ joinedOn: e.target.value })} /></label>
            <label>Course to<input type="date" value={c.endedOn ?? ''} min={c.joinedOn} onChange={(e) => set({ endedOn: e.target.value || null })} /><small className="section-hint">Printed as the course period's end; it can differ from the issue date. Empty = the issue date.</small></label>
            <label>Listed as<select value={c.toolsLabel} onChange={(e) => set({ toolsLabel: e.target.value })}><option>Tools</option><option>Modules</option></select></label>
            <label style={{ gridColumn: '1 / -1' }}>{c.toolsLabel} (comma separated)<input value={tools} maxLength={1500} onChange={(e) => setTools(e.target.value)} placeholder="e.g. AutoCAD, Revit, 3ds Max" /></label>
          </div>
          <Err msg={err} />
          <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={pending}>{pending ? 'Saving…' : 'Save corrections'}</button></div>
        </form>
      )}
      {!c && <Err msg={err} />}
    </Modal>
  )
}

function RevokeModal({ row, onClose, onDone }: { row: CertDeskRow; onClose: () => void; onDone: () => void }) {
  const notify = useNotify()
  const [reason, setReason] = useState('')
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  return (
    <Modal title={`Revoke certificate ${row.certNo} — ${row.name}`} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); start(async () => { const res = await revokeCertificateAction(row.certificateId!, reason); if (!res.ok) return setErr(res.error); notify(`Certificate ${row.certNo} revoked`); onDone() }) }}>
        <p className="section-hint">The certificate stops being valid: its verify link shows REVOKED with this reason, and the student no longer sees it. It stays on record. The branch can then request a new one and issue it again (with a new number).</p>
        <label className="full-label">Reason<span className="required-mark">*</span><textarea required minLength={3} value={reason} onChange={(e) => { setReason(e.target.value); setErr('') }} rows={3} placeholder="e.g. Wrong course name printed" /></label>
        <Err msg={err} />
        <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={pending}>{pending ? 'Revoking…' : 'Revoke certificate'}</button></div>
      </form>
    </Modal>
  )
}

/**
 * Issuing: which course length the certificate prints. The course's own ("4 months"), or, when the student sat longer
 * (or shorter) classes than the usual 2 hours a day, 6 days a week, the time it took at their class hours ("2 months" at
 * 4 hours a day). The course period printed runs from the joining date to that length on.
 */
function IssueModal({ row, onClose, onDone }: { row: CertDeskRow; onClose: () => void; onDone: (m: string) => void }) {
  const [d, setD] = useState<CertDurationChoices | null>(null)
  const [pick, setPick] = useState<CertDurationKey>('course')
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  useEffect(() => {
    void certificateDurationChoicesAction(row.registrationId).then((r) => { if (!r.ok) return setErr(r.error); setD(r.data!) })
  }, [row.registrationId])
  return (
    <Modal title={`Issue the certificate of ${row.name}`} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); start(async () => {
        const res = await approveCertificateAction(row.requestId!, d?.choices.length ? pick : undefined)
        if (!res.ok) return setErr(res.error ?? 'Could not issue')
        onDone(`Certificate issued to ${row.name}`)
      }) }}>
        <p className="section-hint" style={{ margin: '-8px 0 12px' }}>{row.regNo} · {row.course} · joined {day(d?.joined ?? row.joined)}. The course duration it prints is frozen when it is issued.</p>
        {!d ? <p className="section-hint">{err ? '' : 'Loading…'}</p>
          : !d.choices.length ? <p className="section-hint">This course has no length set: the certificate prints the time from joining to the issue date.</p>
          : <div style={{ display: 'grid', gap: 8 }} role="radiogroup" aria-label="Course duration on the certificate">
              <strong style={{ fontSize: 13 }}>Course duration on the certificate</strong>
              {d.choices.map((c) => (
                <label key={c.key} style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}><input type="radio" name="cert-duration" checked={pick === c.key} onChange={() => setPick(c.key)} style={{ width: 'auto', marginTop: 3 }} />
                  <span><strong>{c.label.replace(/^\w/, (m) => m.toUpperCase())}</strong>
                    <small style={{ display: 'block' }}>{c.key === 'course' ? 'The course’s length' : c.note.replace(/^by class hours: /, 'By class hours: ')}{c.endsOn ? ` · course period ${day(d.joined)} to ${day(c.endsOn)}` : ''}</small></span></label>
              ))}
              {d.choices.length === 1 && <small className="reg-note">The student studied at the usual class hours (2 hours a day, 6 days a week), so the course length is printed.</small>}
            </div>}
        <Err msg={err} />
        <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={pending || (!d && !err)}><FileBadge size={14} /> {pending ? 'Issuing…' : 'Issue certificate'}</button></div>
      </form>
    </Modal>
  )
}

function RejectModal({ row, onClose, onDone }: { row: CertDeskRow; onClose: () => void; onDone: () => void }) {
  const notify = useNotify()
  const [reason, setReason] = useState('')
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  return (
    <Modal title={`Reject the certificate request of ${row.name}`} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); start(async () => { const res = await rejectCertificateAction(row.requestId!, reason); if (!res.ok) return setErr(res.error); notify('Request rejected'); onDone() }) }}>
        <p className="section-hint">The branch sees this reason and can request again once it is sorted out.</p>
        <label>Reason<textarea required value={reason} onChange={(e) => setReason(e.target.value)} rows={3} /></label>
        <Err msg={err} />
        <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={pending}>{pending ? 'Saving…' : 'Reject'}</button></div>
      </form>
    </Modal>
  )
}

/**
 * Asking for a student's certificate. It prints the course's name and its tools (a customized course: its own title
 * and modules) — or, when the student learnt something else, a name and tools written here. Frozen at issue.
 */
function RequestModal({ row, onClose, onDone }: { row: CertDeskRow; onClose: () => void; onDone: (m: string) => void }) {
  const [def, setDef] = useState<{ course: string; tools: string[]; toolsLabel: string } | null>(null)
  const [custom, setCustom] = useState(false)
  const [title, setTitle] = useState('')
  const [tools, setTools] = useState('')
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  useEffect(() => {
    void certificateWordingAction(row.registrationId).then((r) => {
      if (!r.ok || !r.data) return setError(r.ok ? 'Course not found' : r.error)
      setDef(r.data); setTitle(r.data.course); setTools(r.data.tools.join('\n'))
    })
  }, [row.registrationId])
  const list = tools.split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean)
  const send = () => start(async () => {
    if (custom && title.trim().length < 2) return setError('Write the course name to print')
    const r = await requestCertificateAction(row.registrationId, custom ? { courseTitle: title, tools } : undefined)
    if (!r.ok) return setError(r.error)
    onDone(`Certificate requested for ${row.name}${custom ? ' (own course name / tools)' : ''}`)
  })
  return (
    <Modal title={`Request the certificate of ${row.name}`} onClose={onClose}>
      {!def ? <p className="section-hint">{error || 'Loading…'}</p> : (
        <>
          <p className="section-hint" style={{ margin: '-8px 0 12px' }}>{row.regNo} · {row.course}. What the certificate prints is frozen when it is issued.</p>
          <div style={{ display: 'grid', gap: 8 }}>
            <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}><input type="radio" checked={!custom} onChange={() => setCustom(false)} style={{ width: 'auto', marginTop: 3 }} />
              <span><strong>As the course</strong><small style={{ display: 'block' }}>{def.course}{def.tools.length ? ` · ${def.toolsLabel}: ${def.tools.join(', ')}` : ''}</small></span></label>
            <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}><input type="radio" checked={custom} onChange={() => setCustom(true)} style={{ width: 'auto', marginTop: 3 }} />
              <span><strong>Own course name and tools</strong><small style={{ display: 'block' }}>When the student learnt different tools, or the certificate should carry another name.</small></span></label>
          </div>
          {custom && (
            <div style={{ marginTop: 12 }}>
              <label className="full-label">Course name on the certificate<span className="required-mark">*</span><input value={title} maxLength={150} onChange={(e) => { setTitle(e.target.value); setError('') }} /></label>
              <label className="full-label">Tools covered (one per line, or separated by commas — up to 12)<textarea rows={5} value={tools} onChange={(e) => setTools(e.target.value)} placeholder={'e.g.\nAutoCAD\nRevit\n3ds Max'} /></label>
              {list.length > 0 && <div className="chip-list" style={{ marginTop: 6 }}>{list.slice(0, 12).map((t) => <span key={t} className="chip">{t}</span>)}</div>}
            </div>
          )}
          <Err msg={error} />
          <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button type="button" className="button primary" disabled={pending} onClick={send}>{pending ? 'Requesting…' : 'Request certificate'}</button></div>
        </>
      )}
    </Modal>
  )
}

/** What blocks a row, by the desk's own wording (documents.ts). */
const needs = (r: CertDeskRow) => ({
  end: r.blockers.some((b) => b.startsWith('Course end date') || b.startsWith('Course runs till')),
  attendance: r.blockers.some((b) => b.startsWith('Attendance')),
  capstone: r.blockers.some((b) => b.startsWith('Capstone')),
  syllabus: r.blockers.find((b) => b.startsWith('Syllabus')) ?? null,
})
const day_ = day
const todayKey = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10) // the date in India

/**
 * Head office completes what is missing for the certificate itself — the course end date, the attendance, the capstone
 * project, the syllabus (every topic marked done) — and issues it in one go, with the course name to print and the issue date (today, the course end, or a day). Fees or a registration on hold are not set here: they are
 * listed, and the certificate is issued once they are sorted out.
 */
function FixModal({ row, onClose, onDone }: { row: CertDeskRow; onClose: () => void; onDone: (m: string) => void }) {
  const n = needs(row)
  const today = todayKey()
  const [end, setEnd] = useState(row.expectedEnd && row.expectedEnd <= today ? row.expectedEnd : today)
  const [classes, setClasses] = useState('30')
  const [present, setPresent] = useState('30')
  const [title, setTitle] = useState('')
  const [tools, setTools] = useState('')
  const [issue, setIssue] = useState(true)
  const [syllabus, setSyllabus] = useState(true)
  const [course, setCourse] = useState<string | null>(null) // the name to print; loaded from the course
  const [defCourse, setDefCourse] = useState('')
  const [dateMode, setDateMode] = useState<'today' | 'end' | 'day'>('today')
  const [day, setDay] = useState(today)
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  useEffect(() => {
    void certificateWordingAction(row.registrationId).then((r) => { const c = r.ok && r.data ? r.data.course : row.course; setDefCourse(c); setCourse(row.certCourseTitle ?? c) })
  }, [row.registrationId, row.course, row.certCourseTitle])
  const endShown = n.end ? end : row.expectedEnd
  const other = row.blockers.filter((b) => !/^(Course end date|Course runs till|Attendance|Capstone|Syllabus)/.test(b))
  const send = () => start(async () => {
    if (n.capstone && title.trim().length < 2) return setError('Write the capstone project title')
    const r = await fixAndIssueCertificateAction(row.registrationId, {
      endDate: n.end ? end : null,
      attendance: n.attendance ? { classes: Number(classes), present: Number(present) } : null,
      capstone: n.capstone ? { title, tools } : null,
      syllabus: !!n.syllabus && syllabus,
      courseTitle: course && course.trim() !== defCourse ? course : null,
      issueDate: dateMode === 'day' ? day : dateMode,
      issue,
    })
    if (!r.ok) return setError(r.error)
    const d = r.data ?? { certNo: null, reasons: [] }
    if (d.certNo) return onDone(`Certificate ${d.certNo} issued to ${row.name}`)
    onDone(d.reasons.length ? `Saved. Still needed for ${row.name}: ${d.reasons.join(' · ')}` : `Saved for ${row.name}: ready to issue`)
  })
  return (
    <Modal title={`Complete & issue — ${row.name}`} onClose={onClose}>
      <p className="section-hint" style={{ margin: '-8px 0 12px' }}>{row.regNo} · {row.course}. Head office sets what is missing here; every change is recorded in the audit log.</p>
      <div style={{ display: 'grid', gap: 12 }}>
        {n.end && <label className="full-label">Course end date<span className="required-mark">*</span><input type="date" required max={today} value={end} onChange={(e) => { setEnd(e.target.value); setError('') }} /><small>Today or earlier: the course then counts as complete.</small></label>}
        {n.attendance && (
          <div>
            <strong style={{ fontSize: 13 }}>Attendance</strong>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <label className="full-label">Classes held<input type="number" min={1} max={1000} required value={classes} onChange={(e) => { setClasses(e.target.value); setError('') }} /></label>
              <label className="full-label">Classes attended<input type="number" min={0} max={1000} required value={present} onChange={(e) => { setPresent(e.target.value); setError('') }} /></label>
            </div>
            <small>Added to the student&apos;s attendance. Now: {row.blockers.find((b) => b.startsWith('Attendance'))}.</small>
          </div>
        )}
        {n.capstone && (
          <div>
            <strong style={{ fontSize: 13 }}>Capstone project (approved by head office)</strong>
            <label className="full-label">Project title<span className="required-mark">*</span><input value={title} maxLength={200} placeholder="e.g. Hospital management system" onChange={(e) => { setTitle(e.target.value); setError('') }} /></label>
            <label className="full-label">Tools used (comma separated)<input value={tools} maxLength={600} placeholder="e.g. React, Node.js, MongoDB" onChange={(e) => setTools(e.target.value)} /></label>
          </div>
        )}
        {n.syllabus && (
          <div>
            <strong style={{ fontSize: 13 }}>Syllabus</strong>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 4 }}><input type="checkbox" checked={syllabus} onChange={(e) => setSyllabus(e.target.checked)} style={{ width: 'auto' }} /> Mark every topic done (for the trainer and the student)</label>
            <small>Now: {n.syllabus.replace(/^Syllabus: /, '')}.</small>
          </div>
        )}
        {issue && (
          <div>
            <strong style={{ fontSize: 13 }}>On the certificate</strong>
            <label className="full-label">Course name<input value={course ?? ''} disabled={course === null} maxLength={150} placeholder="Loading…" onChange={(e) => { setCourse(e.target.value); setError('') }} /><small>{course !== null && course.trim() !== defCourse ? `Changed from the course's own: ${defCourse}` : 'The course’s own name. Change it to print another.'}</small></label>
            <div className="full-label">Issue date
              <div className="col-presets" role="radiogroup" aria-label="Issue date" style={{ marginTop: 6 }}>
                <button type="button" role="radio" aria-checked={dateMode === 'today'} className={dateMode === 'today' ? 'on' : ''} onClick={() => setDateMode('today')}>Today</button>
                <button type="button" role="radio" aria-checked={dateMode === 'end'} className={dateMode === 'end' ? 'on' : ''} onClick={() => setDateMode('end')}>Course end date{endShown ? ` (${day_(endShown)})` : ''}</button>
                <button type="button" role="radio" aria-checked={dateMode === 'day'} className={dateMode === 'day' ? 'on' : ''} onClick={() => setDateMode('day')}>Another date</button>
              </div>
              {dateMode === 'day' && <input type="date" max={today} value={day} onChange={(e) => { setDay(e.target.value); setError('') }} style={{ marginTop: 8 }} />}
              {dateMode === 'end' && !endShown && <small>Worked out from the course&apos;s length.</small>}
            </div>
          </div>
        )}
        {other.length > 0 && <p className="text-amber" style={{ margin: 0, fontSize: 13 }}>Not set here, still needed before issuing: {other.join(' · ')}</p>}
        <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" checked={issue} onChange={(e) => setIssue(e.target.checked)} style={{ width: 'auto' }} /> Issue the certificate now (when nothing else is missing)</label>
      </div>
      <Err msg={error} />
      <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button type="button" className="button primary" disabled={pending} onClick={send}>{pending ? 'Saving…' : issue ? 'Save & issue' : 'Save'}</button></div>
    </Modal>
  )
}

/**
 * Head office issues the ticked students' certificates at once. Where something is missing it is filled in as set here
 * (course end date: from the course's length, else today; the attendance; a capstone project named after the course;
 * every syllabus topic marked done). Whoever still cannot have one (fees due, on hold) is left as they were, and listed with why.
 */
function BulkModal({ rows, onClose, onDone }: { rows: CertDeskRow[]; onClose: () => void; onDone: (m: string) => void }) {
  const [classes, setClasses] = useState('30')
  const [present, setPresent] = useState('30')
  const [project, setProject] = useState('{course} project')
  const [date, setDate] = useState<'today' | 'end'>('today')
  const [error, setError] = useState('')
  const [result, setResult] = useState<{ issued: { name: string; certNo: string }[]; notIssued: { name: string; reasons: string[] }[] } | null>(null)
  const [pending, start] = useTransition()
  const send = () => start(async () => {
    const r = await bulkIssueCertificatesAction(rows.map((x) => x.registrationId), { attendance: { classes: Number(classes), present: Number(present) }, projectTitle: project, issueDate: date })
    if (!r.ok) return setError(r.error)
    if (r.data) setResult(r.data)
  })
  if (result) return (
    <Modal title="Bulk issue: done" onClose={() => onDone(`${result.issued.length} certificate${result.issued.length === 1 ? '' : 's'} issued${result.notIssued.length ? `, ${result.notIssued.length} not` : ''}`)}>
      <p className="section-hint" style={{ margin: '-8px 0 12px' }}><b className="text-green">{result.issued.length} issued</b>{result.notIssued.length > 0 && <> · <b className="text-amber">{result.notIssued.length} not issued</b> (left as they were)</>}</p>
      <div style={{ display: 'grid', gap: 6, maxHeight: 340, overflow: 'auto' }}>
        {result.issued.map((x) => <small key={x.certNo} className="text-green">✓ {x.name} — {x.certNo}</small>)}
        {result.notIssued.map((x, i) => <small key={i} className="text-amber">✗ {x.name} — {x.reasons.join(' · ')}</small>)}
      </div>
      <div className="modal-actions"><button type="button" className="button primary" onClick={() => onDone(`${result.issued.length} certificate${result.issued.length === 1 ? '' : 's'} issued`)}>Close</button></div>
    </Modal>
  )
  return (
    <Modal title={`Issue ${rows.length} certificate${rows.length === 1 ? '' : 's'}`} onClose={onClose}>
      <p className="section-hint" style={{ margin: '-8px 0 12px' }}>For each student, what is missing is filled in as below, then the certificate is issued with the course&apos;s own name. Syllabus topics left are marked done. Students with fees due or on hold are not issued and stay as they are.</p>
      <div style={{ display: 'grid', gap: 12 }}>
        <div>
          <strong style={{ fontSize: 13 }}>Attendance (only where none is recorded or it is too low)</strong>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <label className="full-label">Classes held<input type="number" min={1} max={1000} value={classes} onChange={(e) => setClasses(e.target.value)} /></label>
            <label className="full-label">Classes attended<input type="number" min={0} max={1000} value={present} onChange={(e) => setPresent(e.target.value)} /></label>
          </div>
        </div>
        <label className="full-label">Capstone project title (only where none is approved)<input value={project} maxLength={200} onChange={(e) => setProject(e.target.value)} /><small>{'{course}'} is replaced by each student&apos;s course.</small></label>
        <div className="full-label">Issue date
          <div className="col-presets" role="radiogroup" aria-label="Issue date" style={{ marginTop: 6 }}>
            <button type="button" role="radio" aria-checked={date === 'today'} className={date === 'today' ? 'on' : ''} onClick={() => setDate('today')}>Today</button>
            <button type="button" role="radio" aria-checked={date === 'end'} className={date === 'end' ? 'on' : ''} onClick={() => setDate('end')}>Each student&apos;s course end date</button>
          </div>
          <small>A course with no end date gets the one worked out from its length, or today.</small>
        </div>
        <small>{rows.slice(0, 8).map((r) => r.name).join(', ')}{rows.length > 8 ? ` and ${rows.length - 8} more` : ''}</small>
      </div>
      <Err msg={error} />
      <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button type="button" className="button primary" disabled={pending} onClick={send}>{pending ? `Issuing ${rows.length}…` : `Issue ${rows.length}`}</button></div>
    </Modal>
  )
}

/** What still stands in the way, one item per line (fees, attendance, project, the course's time, the syllabus). */
function Blockers({ list, title }: { list: string[]; title: string }) {
  if (!list.length) return null
  return (
    <div className="cd-why" role="note" aria-label={`${title}: ${list.join('; ')}`}>
      <strong><AlertTriangle size={13} aria-hidden="true" /> {title}</strong>
      <ul>{list.map((b) => <li key={b}>{b}</li>)}</ul>
    </div>
  )
}
