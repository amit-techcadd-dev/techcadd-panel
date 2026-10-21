'use client'
// Accepting or turning down a student another branch moves here (Transfers and Student Requests). Accepting first checks
// who the student is in this branch: a record with the same mobile is used only if it is them.
import { useEffect, useState, useTransition } from 'react'
import { acceptTransferAction, rejectTransferAction, transferPersonCheckAction } from '@/app/actions'
import { Modal } from '@/components/modal'
import type { PersonMatch, TransferRow } from '@/modules/registrations/transfer'

const inr = (paise: number) => '₹' + (paise / 100).toLocaleString('en-IN')

export function TransferDecision({ row, accept, onClose, onDone }: { row: TransferRow; accept: boolean; onClose: () => void; onDone: (msg: string) => void }) {
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  const [match, setMatch] = useState<PersonMatch | null>(null)
  const [same, setSame] = useState(false)
  useEffect(() => {
    if (!accept) return
    let live = true
    void transferPersonCheckAction(row.id).then((r) => { if (live) r.ok ? setMatch(r.data ?? null) : setError(r.error) })
    return () => { live = false }
  }, [row.id, accept])
  const blocked = match?.kind === 'other' || match?.kind === 'login'

  function decide() {
    if (!accept && note.trim().length < 3) return setError('Say why the transfer is turned down.')
    if (accept && match?.kind === 'maybe' && !same) return setError('Confirm it is the same student first.')
    start(async () => {
      const res = accept ? await acceptTransferAction(row.id, note || null, same) : await rejectTransferAction(row.id, note)
      if (!res.ok) return setError(res.error)
      onDone(accept ? `${row.name} is now ${(res.data as { regNo: string }).regNo} in ${row.toBranch}` : `Transfer of ${row.name} turned down`)
    })
  }

  return (
    <Modal title={`${accept ? 'Accept' : 'Turn down'} transfer — ${row.name}`} onClose={onClose}>
      <p className="section-hint" style={{ margin: '-8px 0 14px' }}>
        {accept
          ? `${row.name} (${row.fromRegNo}) joins ${row.toBranch} with a new registration number, the same course and total fees, what was paid at ${row.fromBranch} written in, and ${row.balance > 0 ? `${inr(row.balance)} still to pay` : 'nothing left to pay'}. Their login moves too.`
          : `${row.name} stays at ${row.fromBranch}.`}
      </p>
      {accept && (!match
        ? <p className="section-hint">Checking the student&apos;s record in this branch…</p>
        : match.kind === 'none'
          ? <p className="section-hint">No record in this branch has this mobile: a new student record is made.</p>
          : (
            <div className={`review-card${blocked ? ' text-red' : ''}`} style={{ display: 'block', marginBottom: 12 }}>
              <strong>{match.kind === 'same' ? 'Already in this branch' : blocked ? 'This mobile belongs to someone else here' : 'Is this the same student?'}</strong>
              <div style={{ fontSize: 12, marginTop: 6 }}>
                <div>Moving in: <b>{match.student.name}</b>{match.student.dob ? ` · born ${match.student.dob}` : ''}{match.student.email ? ` · ${match.student.email}` : ''}</div>
                <div>Record here: <b>{match.existing.name}</b>{match.existing.dob ? ` · born ${match.existing.dob}` : ''}{match.existing.email ? ` · ${match.existing.email}` : ''}{match.existing.hasLogin ? ' · has a student login' : ''}</div>
                <div style={{ marginTop: 4 }}>{match.kind === 'same' ? `The same student (${match.why}): the transfer is added to this record.` : blocked ? `Cannot accept: ${match.why}. Correct the mobile on one of the two records${match.kind === 'login' ? ', or ask head office' : ''}, then accept.` : `Not sure: ${match.why}.`}</div>
              </div>
              {match.kind === 'maybe' && <label style={{ display: 'flex', gap: 6, marginTop: 8, fontSize: 12 }}><input type="checkbox" checked={same} onChange={(e) => { setSame(e.target.checked); setError('') }} /> Yes, it is the same student: add the transfer to this record</label>}
            </div>
          ))}
      <label className="full-label">{accept ? 'Note (optional)' : 'Reason'}{!accept && <span className="required-mark">*</span>}<textarea value={note} onChange={(e) => { setNote(e.target.value); setError('') }} placeholder={accept ? 'e.g. Joins the evening batch' : 'e.g. No seat in this course'} /></label>
      {error && <p role="alert" className="form-problem">{error}</p>}
      <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button type="button" className="button primary" disabled={pending || (accept && (!match || blocked))} onClick={decide}>{pending ? 'Saving…' : accept ? 'Accept transfer' : 'Turn down'}</button></div>
    </Modal>
  )
}
