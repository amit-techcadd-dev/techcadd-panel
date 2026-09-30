'use client'

import { useMemo, useState, useTransition } from 'react'
import { Search } from 'lucide-react'
import { approveCertificateAction, rejectCertificateAction, requestCertificateAction, revokeCertificateAction } from '@/app/actions'
import { Err, Modal } from '@/components/modal'
import type { CertOverviewRow } from '@/modules/certificates/service'

export function StudentsPanel({ rows, canRequest, canApprove, notify }: { rows: CertOverviewRow[]; canRequest: boolean; canApprove: boolean; notify: (m: string) => void }) {
  const [q, setQ] = useState('')
  const [reasonFor, setReasonFor] = useState<{ row: CertOverviewRow; kind: 'reject' | 'revoke' } | null>(null)
  const [busy, start] = useTransition()
  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase()
    return s ? rows.filter((r) => `${r.name} ${r.regNo}`.toLowerCase().includes(s)) : rows
  }, [rows, q])

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, okMsg: string) =>
    start(async () => { const r = await fn(); notify(r.ok ? okMsg : (r as { error: string }).error) })

  return (
    <section className="page-container table-page">
      <div className="page-heading"><div><p className="eyebrow">Management / Students</p><h1>Students &amp; certificates</h1><p className="subheading">A certificate needs zero fee balance, the attendance minimum and an approved capstone. Blockers are shown exactly.</p></div></div>
      <div className="table-summary">
        <div><strong>{rows.length}</strong><span>Registrations</span></div>
        <div><strong className="text-green">{rows.filter((r) => r.eligibility.eligible && !r.certificateId).length}</strong><span>Eligible now</span></div>
        <div><strong className="text-amber">{rows.filter((r) => r.requestStatus === 'pending').length}</strong><span>Awaiting approval</span></div>
        <div><strong className="text-blue">{rows.filter((r) => r.certificateId && !r.revoked).length}</strong><span>Issued</span></div>
      </div>
      <div className="panel table-panel">
        <div className="table-toolbar"><div className="table-search"><Search size={16} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or registration ID…" /></div></div>
        <div className="table-scroll">
          <table>
            <thead><tr><th>Student</th><th>Course</th><th>Attendance</th><th>Certificate status</th><th /></tr></thead>
            <tbody>
              {filtered.map((r) => {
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
                        <span className="status-badge status-green"><span className="status-dot" />{r.requestStatus === 'pending' ? 'Awaiting approval' : 'Eligible'}</span>
                      ) : (
                        <div>{el.reasons.map((x) => <small key={x} style={{ display: 'block', color: '#b45309' }}>{x}</small>)}</div>
                      )}
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                        {!r.certificateId && canRequest && r.requestStatus !== 'pending' && <button className="filter-button" disabled={busy} onClick={() => run(() => requestCertificateAction(r.registrationId), 'Certificate requested')}>Request</button>}
                        {!r.certificateId && canApprove && r.requestStatus === 'pending' && r.requestId && (
                          <>
                            <button className="filter-button" disabled={busy || !el.eligible} title={el.eligible ? '' : el.reasons.join('; ')} onClick={() => run(() => approveCertificateAction(r.requestId!), 'Certificate issued')}>Approve</button>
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
              {!filtered.length && <tr><td colSpan={5} style={{ textAlign: 'center', padding: 28, color: '#8b98aa' }}>{rows.length ? 'No matches.' : 'No students registered yet.'}</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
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
