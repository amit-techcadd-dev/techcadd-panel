'use client'
// Students moving between branches. Out: asked by this branch, waiting for the other to accept (and cancellable while
// it waits). In: asked by another branch, accepted or turned down here. Accepting moves the student, the course, what
// is still to pay and the coming installments; until then the branch they leave keeps everything.
import { UploadButton } from '@/components/upload-button'
import { useState, useTransition } from 'react'

import { ArrowRight } from 'lucide-react'
import { cancelTransferAction, removeRecordAction } from '@/app/actions'
import { DeleteButton } from '@/components/delete-button'
import { TransferDecision } from '@/components/transfer-decision'
import { ExportButton } from '@/components/export-button'
import { NewMoveButton } from '@/components/student-move'
import type { TransferRow } from '@/modules/registrations/transfer'
import { useNavRouter } from '@/components/nav-progress'

const inr = (paise: number) => '₹' + (paise / 100).toLocaleString('en-IN')
const fmt = (d: string | null) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—')
const STATUS: Record<TransferRow['status'], [string, string]> = {
  pending: ['Waiting', 'status-amber'], accepted: ['Transferred', 'status-green'], rejected: ['Turned down', 'status-red'], cancelled: ['Cancelled', 'status-slate'],
}

export function TransfersPanel({ rows, canAccept, canCancel, canDelete = false, newBranches, scope }: { rows: TransferRow[]; canAccept: boolean; canCancel: boolean; canDelete?: boolean; newBranches: { id: string; name: string }[]; scope: string }) {
  const router = useNavRouter()
  const [view, setView] = useState<'all' | 'in' | 'out' | 'pending'>(rows.some((r) => r.status === 'pending') ? 'pending' : 'all')
  const [deciding, setDeciding] = useState<{ row: TransferRow; accept: boolean } | null>(null)
  const [msg, setMsg] = useState('')
  const [pending, start] = useTransition()
  const shown = rows.filter((r) => view === 'all' || (view === 'pending' ? r.status === 'pending' : r.direction === view || r.direction === 'both'))
  const count = (f: (r: TransferRow) => boolean) => rows.filter(f).length

  function cancel(row: TransferRow) {
    start(async () => {
      const res = await cancelTransferAction(row.id)
      setMsg(res.ok ? `Transfer of ${row.name} cancelled` : res.error)
      router.refresh()
    })
  }

  return (
    <section className="page-container table-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Admissions / Transfer Requests</p>
          <h1>Transfer requests</h1>
          <p className="subheading">Students moving between branches{scope ? ` · ${scope}` : ''}. The branch a student leaves sends a request (Request Transfer, or Registrations → transfer icon); the counselor of the branch they go to accepts here or in Student Requests. Nothing moves until then: on acceptance the registration, fees still due, installments, documents and login move.</p>
        </div>
        <div className="heading-actions"><UploadButton kinds={['transfers']} /><ExportButton list="transfers" />{newBranches.length > 0 && <NewMoveButton kind="transfer" branches={newBranches} onDone={() => router.refresh()} />}</div>
      </div>
      <div className="table-summary">
        <div><strong className="text-amber">{count((r) => r.status === 'pending')}</strong><span>Waiting</span></div>
        <div><strong>{count((r) => r.direction === 'in' && r.status === 'accepted')}</strong><span>Came in</span></div>
        <div><strong>{count((r) => r.direction === 'out' && r.status === 'accepted')}</strong><span>Went out</span></div>
      </div>
      {msg && <p className="fee-note" role="status">{msg}</p>}
      <div className="seg" role="tablist" style={{ marginBottom: 14 }}>
        {([['pending', 'Waiting'], ['in', 'Coming in'], ['out', 'Going out'], ['all', 'All']] as const).map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={view === k} className={view === k ? 'on' : ''} onClick={() => setView(k)}>{l}</button>)}
      </div>
      <div className="panel table-panel">
        <div className="table-scroll"><table>
          <thead><tr><th>Student</th><th>From → to</th><th>Reason</th><th>Balance when asked</th><th>Asked</th><th>Status</th><th /></tr></thead>
          <tbody>
            {shown.map((r) => {
              const mineIn = r.direction === 'in' || r.direction === 'both', mineOut = r.direction === 'out' || r.direction === 'both'
              return (
                <tr key={r.id}>
                  <td><strong>{r.name}</strong><small>{r.phone}{r.course ? ` · ${r.course}` : ''}</small></td>
                  <td>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>{r.fromBranch} <ArrowRight size={13} /> {r.toBranch}</span>
                    <small>{mineOut && r.balance != null ? <a className="id-text" href={`/fees/${r.fromRegistrationId}`}>{r.fromRegNo}</a> : r.fromRegNo}{r.toRegNo && <> → {mineIn && r.balance != null ? <a className="id-text" href={`/fees/${r.toRegistrationId}`}>{r.toRegNo}</a> : r.toRegNo}</>}</small>
                  </td>
                  <td style={{ maxWidth: 240 }}>{r.reason}</td>
                  <td>{r.balance == null ? '—' : r.balance > 0 ? inr(r.balance) : 'Cleared'}</td>
                  <td>{fmt(r.requestedAt)}<small>{r.requestedBy ?? '—'}</small></td>
                  <td><span className={`status-badge ${STATUS[r.status][1]}`}><span className="status-dot" />{STATUS[r.status][0]}</span>{r.decidedAt && <small>{r.decidedBy ?? '—'}, {fmt(r.decidedAt)}</small>}{r.decisionNote && <small>{r.decisionNote}</small>}</td>
                  <td><div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                    {r.status === 'pending' && mineIn && canAccept && <><button type="button" className="filter-button" disabled={pending} onClick={() => setDeciding({ row: r, accept: true })}>Accept</button>
                      <button type="button" className="filter-button" disabled={pending} onClick={() => setDeciding({ row: r, accept: false })}>Turn down</button></>}
                    {r.status === 'pending' && mineOut && canCancel && <button type="button" className="filter-button" disabled={pending} onClick={() => cancel(r)}>Cancel</button>}
                    {r.status !== 'accepted' && canDelete && <DeleteButton what={`Transfer request for ${r.name}`} run={() => removeRecordAction('transfer', r.id)} onDone={() => router.refresh()} />}
                  </div></td>
                </tr>
              )
            })}
            {!shown.length && <tr><td colSpan={7} style={{ textAlign: 'center', padding: 28, color: '#8b98aa' }}>No transfers here.</td></tr>}
          </tbody>
        </table></div>
      </div>
      {deciding && <TransferDecision row={deciding.row} accept={deciding.accept} onClose={() => setDeciding(null)} onDone={(m) => { setDeciding(null); setMsg(m); router.refresh() }} />}
    </section>
  )
}
