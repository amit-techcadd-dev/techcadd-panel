'use client'

import { useState, useTransition } from 'react'
import { Search } from 'lucide-react'
import { approveCertificateAction, clearCertificateFeesAction, createStudentLoginAction, queryStudentsAction, rejectCertificateAction, requestCertificateAction, revokeCertificateAction } from '@/app/actions'
import { Pager } from '@/components/pager'
import { usePagedList } from '@/components/use-paged-list'
import type { Summaries } from '@/modules/reports/service'
import { Err, Modal } from '@/components/modal'
import type { CertOverviewRow } from '@/modules/certificates/service'

export function StudentsPanel({ rows, total, summary, canRequest, canApprove, canClear, canCreateLogin, notify }: { rows: CertOverviewRow[]; total: number; summary: Summaries['students']; canRequest: boolean; canClear: boolean; canApprove: boolean; canCreateLogin: boolean; notify: (m: string) => void }) {
  const list = usePagedList({ rows, total }, queryStudentsAction)
  const [reasonFor, setReasonFor] = useState<{ row: CertOverviewRow; kind: 'reject' | 'revoke' } | null>(null)
  const [busy, start] = useTransition()
  const [loginFor, setLoginFor] = useState<CertOverviewRow | null>(null)
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, okMsg: string) =>
    start(async () => { const r = await fn(); notify(r.ok ? okMsg : (r as { error: string }).error) })

  return (
    <section className="page-container table-page">
      <div className="page-heading"><div><p className="eyebrow">Management / Students</p><h1>Students &amp; certificates</h1><p className="subheading">A certificate needs zero fee balance, the attendance minimum and an approved capstone. Blockers are shown exactly.</p></div></div>
      <div className="table-summary">
        <div><strong>{summary.total.toLocaleString('en-IN')}</strong><span>Registrations</span></div>
        <div><strong className="text-green">{summary.eligible}</strong><span>Eligible now</span></div>
        <div><strong className="text-amber">{summary.awaiting}</strong><span>Awaiting approval</span></div>
        <div><strong className="text-blue">{summary.issued}</strong><span>Issued</span></div>
      </div>
      <div className="panel table-panel">
        <div className="table-toolbar"><div className="table-search"><Search size={16} /><input value={list.q} onChange={(e) => list.setQ(e.target.value)} placeholder="Search by name or registration ID…" /></div></div>
        <div className="table-scroll">
          <table>
            <thead><tr><th>Student</th><th>Course</th><th>Attendance</th><th>Certificate status</th><th /></tr></thead>
            <tbody>
              {list.rows.map((r) => {
                const el = r.eligibility
                return (
                  <tr key={r.registrationId}>
                    <td><div><strong>{r.name}</strong><span style={{ display: 'block' }}>{r.regNo}</span></div></td>
                    <td>{r.course}</td>
                    <td>{el.sessionsTotal ? `${el.attendancePct}%` : '—'}</td>
                    <td>
                      {r.certificateId ? (
                        <span><span className={`status-badge ${r.revoked ? 'status-red' : 'status-green'}`}><span className="status-dot" />{r.revoked ? 'Revoked' : 'Issued'}</span> <small>{r.certNo}</small></span>
                      ) : el.eligible ? (
                        <span className="status-badge status-green"><span className="status-dot" />{r.requestStatus === 'pending' ? (r.feeCleared ? 'Fees cleared · ready to issue' : 'Awaiting accounts clearance') : 'Eligible'}</span>
                      ) : (
                        <div>{el.reasons.map((x) => <small key={x} style={{ display: 'block', color: '#b45309' }}>{x}</small>)}</div>
                      )}
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                        {canCreateLogin && (r.hasLogin ? <span className="status-badge status-slate"><span className="status-dot" />Has login</span> : <button className="filter-button" onClick={() => setLoginFor(r)}>Portal login</button>)}
                        {!r.certificateId && canRequest && r.requestStatus !== 'pending' && <button className="filter-button" disabled={busy} onClick={() => run(() => requestCertificateAction(r.registrationId), 'Certificate requested')}>Request</button>}
                        {!r.certificateId && canClear && r.requestStatus === 'pending' && r.requestId && !r.feeCleared && (
                          <button className="filter-button" disabled={busy || el.feeBalance > 0} title={el.feeBalance > 0 ? 'Fees are still due' : 'Confirm nothing is due'} onClick={() => run(() => clearCertificateFeesAction(r.requestId!), 'Fees cleared')}>Clear fees</button>
                        )}
                        {!r.certificateId && canApprove && r.requestStatus === 'pending' && r.requestId && (
                          <>
                            <button className="filter-button" disabled={busy || !el.eligible || !r.feeCleared} title={!r.feeCleared ? 'Waiting for accounts to clear the fees' : el.eligible ? '' : el.reasons.join('; ')} onClick={() => run(() => approveCertificateAction(r.requestId!), 'Certificate issued')}>Issue certificate</button>
                            <button className="filter-button" disabled={busy} onClick={() => setReasonFor({ row: r, kind: 'reject' })}>Reject</button>
                          </>
                        )}
                        {r.certificateId && r.verificationHash && <><a className="filter-button" href={`/verify/${r.verificationHash}/certificate`} target="_blank" rel="noreferrer">Print</a><a className="filter-button" href={`/verify/${r.verificationHash}`} target="_blank" rel="noreferrer">Verify</a></>}
                        {r.certificateId && !r.revoked && canApprove && <button className="filter-button" onClick={() => setReasonFor({ row: r, kind: 'revoke' })}>Revoke</button>}
                      </div>
                    </td>
                  </tr>
                )
              })}
              {!list.rows.length && !list.loading && <tr><td colSpan={5} style={{ textAlign: 'center', padding: 28, color: '#8b98aa' }}>{list.q ? 'No matches.' : 'No students registered yet.'}</td></tr>}
            </tbody>
          </table>
        </div>
        <Pager page={list.page} pages={list.pages} total={list.total} shown={list.rows.length} loading={list.loading} setPage={list.setPage} noun="students" />
      </div>
      {loginFor && <LoginModal row={loginFor} onClose={() => setLoginFor(null)} />}
      {reasonFor && <ReasonModal ctx={reasonFor} onClose={() => setReasonFor(null)} onDone={(m) => { setReasonFor(null); notify(m) }} />}
    </section>
  )
}

function ReasonModal({ ctx, onClose, onDone }: { ctx: { row: CertOverviewRow; kind: 'reject' | 'revoke' }; onClose: () => void; onDone: (m: string) => void }) {
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  const { row, kind } = ctx
  function submit(e: React.FormEvent) {
    e.preventDefault()
    start(async () => {
      const res = kind === 'reject' ? await rejectCertificateAction(row.requestId!, reason) : await revokeCertificateAction(row.certificateId!, reason)
      if (!res.ok) return setError(res.error)
      onDone(kind === 'reject' ? 'Request rejected' : 'Certificate revoked')
    })
  }
  return (
    <Modal title={`${kind === 'reject' ? 'Reject request' : 'Revoke certificate'} — ${row.name}`} onClose={onClose}>
      <form onSubmit={submit}>
        <label className="full-label">Reason<span className="required-mark">*</span><textarea required minLength={3} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
        <Err msg={error} />
        <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={pending}>{pending ? 'Saving…' : kind === 'reject' ? 'Reject' : 'Revoke'}</button></div>
      </form>
    </Modal>
  )
}

function LoginModal({ row, onClose }: { row: CertOverviewRow; onClose: () => void }) {
  const [email, setEmail] = useState(row.email ?? '')
  const [error, setError] = useState('')
  const [made, setMade] = useState<{ email: string; tempPassword: string } | null>(null)
  const [pending, start] = useTransition()
  function submit(e: React.FormEvent) {
    e.preventDefault()
    start(async () => {
      const res = await createStudentLoginAction(row.registrationId, email)
      if (!res.ok) return setError(res.error)
      setMade(res.data!)
    })
  }
  return (
    <Modal title={`Portal login — ${row.name}`} onClose={onClose}>
      {made ? (
        <>
          <p className="section-hint" style={{ margin: '-8px 0 12px' }}>Give these to the student now. The password is shown only once.</p>
          <div className="review-card" style={{ flexDirection: 'column', alignItems: 'flex-start' }}><span>Email: <strong>{made.email}</strong></span><span>Temporary password: <code style={{ fontSize: 14, userSelect: 'all' }}>{made.tempPassword}</code></span></div>
          <div className="modal-actions"><button className="button primary" onClick={onClose}>Done</button></div>
        </>
      ) : (
        <form onSubmit={submit}>
          <div className="form-grid"><label style={{ gridColumn: '1 / -1' }}>Student email (used to sign in)<span className="required-mark">*</span><input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label></div>
          <Err msg={error} />
          <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={pending}>{pending ? 'Creating…' : 'Create login'}</button></div>
        </form>
      )}
    </Modal>
  )
}
