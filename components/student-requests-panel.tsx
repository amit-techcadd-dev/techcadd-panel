'use client'
// Student Requests: students another branch sends here. 1. To accept (the counselor): students moving here for good
// (transfers) and students coming for some classes (shared); accepted or turned down. 2. To put in a batch (the academic
// manager): each accepted student joins one of this branch's batches, and so its trainer.
import { useState, useTransition } from 'react'

import { ArrowRight } from 'lucide-react'
import { acceptShareAction, declineShareAction, placeIncomingAction, removeRecordAction } from '@/app/actions'
import { DeleteButton } from '@/components/delete-button'
import { Modal } from '@/components/modal'
import { TransferDecision } from '@/components/transfer-decision'
import type { HostBatch, ShareRow } from '@/modules/registrations/shares'
import type { TransferRow } from '@/modules/registrations/transfer'
import { useNavRouter } from '@/components/nav-progress'

const fmt = (d: string | null) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—')
type Item = { kind: 'transfer'; row: TransferRow } | { kind: 'share'; row: ShareRow }
const regNo = (i: Item) => (i.kind === 'transfer' ? i.row.toRegNo ?? i.row.fromRegNo : i.row.regNo)
const KIND = { transfer: ['Request Transfer', 'status-violet'], share: ['Request Class', 'status-blue'] } as const

export function StudentRequestsPanel({ acceptTransfers, acceptShares, placeTransfers, placeShares, canAccept, canPlace, canDeleteTransfer = false, canDeleteShare = false, batches, scope }: {
  acceptTransfers: TransferRow[]; acceptShares: ShareRow[]; placeTransfers: TransferRow[]; placeShares: ShareRow[]
  canAccept: boolean; canPlace: boolean; canDeleteTransfer?: boolean; canDeleteShare?: boolean; batches: HostBatch[]; scope: string
}) {
  const router = useNavRouter()
  const toAccept: Item[] = [...acceptTransfers.map((row) => ({ kind: 'transfer' as const, row })), ...acceptShares.map((row) => ({ kind: 'share' as const, row }))]
    .sort((a, b) => a.row.requestedAt.localeCompare(b.row.requestedAt))
  const toPlace: Item[] = [...placeTransfers.map((row) => ({ kind: 'transfer' as const, row })), ...placeShares.map((row) => ({ kind: 'share' as const, row }))]
    .sort((a, b) => (a.row.decidedAt ?? '').localeCompare(b.row.decidedAt ?? ''))
  const [tab, setTab] = useState<'accept' | 'place'>(canAccept && (toAccept.length || !canPlace) ? 'accept' : 'place')
  const [transfer, setTransfer] = useState<{ row: TransferRow; accept: boolean } | null>(null)
  const [share, setShare] = useState<{ row: ShareRow; accept: boolean } | null>(null)
  const [placing, setPlacing] = useState<Item | null>(null)
  const [batchId, setBatchId] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [msg, setMsg] = useState('')
  const [pending, start] = useTransition()
  const next = canPlace ? ': now assign a trainer' : ': the academic manager assigns a trainer'
  const done = (m: string) => { setTransfer(null); setShare(null); setPlacing(null); setMsg(m); router.refresh() }

  function decideShare() {
    if (!share) return
    const { row, accept } = share
    if (!accept && note.trim().length < 3) return setError('Say why.')
    start(async () => {
      const res = accept ? await acceptShareAction(row.id, null, note || null) : await declineShareAction(row.id, note)
      if (!res.ok) return setError(res.error)
      done(accept ? `${row.name} accepted${next}` : `Request for ${row.name} turned down`)
    })
  }
  function place() {
    if (!placing) return
    if (!batchId) return setError('Choose the batch the student joins.')
    start(async () => {
      const res = await placeIncomingAction(placing.kind, placing.row.id, batchId)
      if (!res.ok) return setError(res.error)
      const b = batches.find((x) => x.id === batchId)
      done(`${placing.row.name} joins ${b?.name}${b?.trainer ? ` with ${b.trainer}` : ''}`)
    })
  }
  const openAccept = (i: Item, accept: boolean) => { setError(''); setNote(''); if (i.kind === 'transfer') setTransfer({ row: i.row, accept }); else setShare({ row: i.row, accept }) }
  const cells = (i: Item) => <>
    <td><strong>{i.row.name}</strong><small>{regNo(i)}{i.row.course ? ` · ${i.row.course}` : ''}</small>{i.row.phone && <small>{i.row.phone}</small>}</td>
    <td><span className={`status-badge ${KIND[i.kind][1]}`}>{KIND[i.kind][0]}</span>{i.kind === 'share' && <small>{i.row.mode === 'online' ? 'Online' : 'Classroom'}{i.row.schedule ? ` · ${i.row.schedule}` : ''}</small>}</td>
    <td><span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>{i.row.fromBranch} <ArrowRight size={13} /> {i.row.toBranch}</span></td>
    <td style={{ maxWidth: 240 }}>{i.kind === 'transfer' ? i.row.reason : i.row.note}</td>
  </>
  const empty = (text: string) => <tr><td colSpan={6} style={{ textAlign: 'center', padding: 28, color: '#8b98aa' }}>{text}</td></tr>

  return (
    <section className="page-container table-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Admissions / Student Requests</p>
          <h1>Student requests</h1>
          <p className="subheading">Requests from other branches{scope ? ` · ${scope}` : ''}. Request Transfer: the student moves here for good (registration, fees still due and login come once accepted). Request Class: the student only comes for some classes (registration and fees stay at their branch). The counselor accepts, then the academic manager assigns a trainer’s batch.</p>
        </div>
      </div>
      <div className="table-summary">
        <div><strong className="text-amber">{toAccept.length}</strong><span>To accept</span></div>
        <div><strong className="text-amber">{toPlace.length}</strong><span>Waiting for a trainer</span></div>
      </div>
      {msg && <p className="fee-note" role="status">{msg}</p>}
      {canAccept && canPlace && (
        <div className="seg" role="tablist" style={{ marginBottom: 14 }}>
          <button type="button" role="tab" aria-selected={tab === 'accept'} className={tab === 'accept' ? 'on' : ''} onClick={() => setTab('accept')}>To accept ({toAccept.length})</button>
          <button type="button" role="tab" aria-selected={tab === 'place'} className={tab === 'place' ? 'on' : ''} onClick={() => setTab('place')}>Assign a trainer ({toPlace.length})</button>
        </div>
      )}
      {tab === 'accept' && canAccept ? (
        <div className="panel table-panel">
          <div className="table-scroll"><table>
            <thead><tr><th>Student</th><th>Type</th><th>From → here</th><th>Why</th><th>Asked</th><th /></tr></thead>
            <tbody>
              {toAccept.map((i) => (
                <tr key={`${i.kind}-${i.row.id}`}>
                  {cells(i)}
                  <td>{fmt(i.row.requestedAt)}<small>{i.row.requestedBy ?? '—'}</small></td>
                  <td><div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                    <button type="button" className="filter-button" disabled={pending} onClick={() => openAccept(i, true)}>Accept</button>
                    <button type="button" className="filter-button" disabled={pending} onClick={() => openAccept(i, false)}>Turn down</button>
                    {(i.kind === 'transfer' ? canDeleteTransfer : canDeleteShare) && <DeleteButton what={`${i.kind === 'transfer' ? 'Transfer' : 'Class'} request for ${i.row.name}`} run={() => removeRecordAction(i.kind, i.row.id)} onDone={() => router.refresh()} />}
                  </div></td>
                </tr>
              ))}
              {!toAccept.length && empty('No students waiting to be accepted.')}
            </tbody>
          </table></div>
        </div>
      ) : canPlace && (
        <div className="panel table-panel">
          <div className="table-scroll"><table>
            <thead><tr><th>Student</th><th>Type</th><th>From → here</th><th>Why</th><th>Accepted</th><th /></tr></thead>
            <tbody>
              {toPlace.map((i) => (
                <tr key={`${i.kind}-${i.row.id}`}>
                  {cells(i)}
                  <td>{fmt(i.row.decidedAt)}<small>{i.row.decidedBy ?? '—'}</small></td>
                  <td><div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <button type="button" className="filter-button" disabled={pending} onClick={() => { setPlacing(i); setBatchId(''); setError('') }}>Assign trainer</button>
                  </div></td>
                </tr>
              ))}
              {!toPlace.length && empty('Every student who came in is in a batch.')}
            </tbody>
          </table></div>
        </div>
      )}
      {transfer && <TransferDecision row={transfer.row} accept={transfer.accept} onClose={() => setTransfer(null)} onDone={(m) => done(transfer.accept ? m + next : m)} />}
      {share && (
        <Modal title={`${share.accept ? 'Accept' : 'Turn down'} — ${share.row.name}`} onClose={() => setShare(null)}>
          <p className="section-hint" style={{ margin: '-8px 0 14px' }}>
            {share.accept ? `${share.row.name} (${share.row.regNo}, ${share.row.fromBranch}) comes here for some classes only: their registration number and fees do not change. The academic manager then puts them in a batch, with a trainer. Fees, certificate and records stay at ${share.row.fromBranch}, where the classes here count.` : `${share.row.name} keeps taking classes at ${share.row.fromBranch} only.`}
          </p>
          <label className="full-label">{share.accept ? 'Note (optional)' : 'Reason'}{!share.accept && <span className="required-mark">*</span>}<textarea value={note} onChange={(e) => { setNote(e.target.value); setError('') }} placeholder={share.accept ? 'e.g. Tue/Thu evenings suit us' : 'e.g. No seat in this course'} /></label>
          {error && <p role="alert" className="form-problem">{error}</p>}
          <div className="modal-actions"><button type="button" className="button secondary" onClick={() => setShare(null)}>Back</button><button type="button" className="button primary" disabled={pending} onClick={decideShare}>{pending ? 'Saving…' : share.accept ? 'Accept' : 'Turn down'}</button></div>
        </Modal>
      )}
      {placing && (
        <Modal title={`Assign a trainer — ${placing.row.name}`} onClose={() => setPlacing(null)}>
          <p className="section-hint" style={{ margin: '-8px 0 14px' }}>{placing.row.name} ({regNo(placing)}{placing.row.course ? `, ${placing.row.course}` : ''}) joins the batch you choose, and so its trainer: their attendance and marks are taken there.</p>
          <div className="form-grid"><label>Batch<span className="required-mark">*</span><select value={batchId} required onChange={(e) => { setBatchId(e.target.value); setError('') }}>
            <option value="" disabled>Select batch</option>
            {batches.map((b) => <option key={b.id} value={b.id} disabled={!!b.capacity && b.members >= b.capacity}>{b.name}{b.course ? ` · ${b.course}` : ''} · {b.trainer ?? 'no trainer yet'}{b.time ? ` · ${b.time}` : ''} ({b.members}{b.capacity ? `/${b.capacity}` : ''})</option>)}
          </select></label></div>
          {!batches.length && <p className="section-hint">This branch has no active batch yet: add one first (Students → Batches).</p>}
          {error && <p role="alert" className="form-problem">{error}</p>}
          <div className="modal-actions"><button type="button" className="button secondary" onClick={() => setPlacing(null)}>Back</button><button type="button" className="button primary" disabled={pending || !batches.length} onClick={place}>{pending ? 'Saving…' : 'Assign'}</button></div>
        </Modal>
      )}
    </section>
  )
}
