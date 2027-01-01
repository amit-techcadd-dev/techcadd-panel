'use client'
// Put a student on hold, discontinue them or bring them back (Students list), always with the reason. The reason is
// kept with the change and shown on the lists (under the status) and in the student's details (Status history).
import { useState, useTransition } from 'react'
import { transitionRegistrationAction } from '@/app/actions'
import { Err, Modal } from '@/components/modal'
import { REG_STATUS_LABEL, REG_TRANSITIONS } from '@/modules/registrations/status'
import type { RegistrationStatus } from '@/lib/db/schema'

export const REG_TONE: Record<string, string> = { active: 'status-green', on_hold: 'status-amber', discontinued: 'status-red', completed: 'status-blue', transferred: 'status-slate' }

/** The status, and under it why (on hold / discontinued), the whole reason on hover. */
export function StudentStatus({ status, note }: { status: string; note?: string | null }) {
  return (
    <>
      <span className={`status-badge ${REG_TONE[status] ?? 'status-slate'}`} title={note ? `Reason: ${note}` : undefined}><span className="status-dot" />{REG_STATUS_LABEL[status as RegistrationStatus] ?? status}</span>
      {note && <small className="status-remark" title={`Reason: ${note}`}>{note}</small>}
    </>
  )
}

export function StudentStatusModal({ row, canReactivate, onClose, onDone }: {
  row: { registrationId: string; regNo: string; name: string; status: string; statusNote?: string | null }; canReactivate: boolean; onClose: () => void; onDone: (m: string) => void
}) {
  const options = (REG_TRANSITIONS[row.status as RegistrationStatus] ?? []).filter((s) => s !== 'completed' && (canReactivate || (row.status !== 'completed' && (s !== 'active' || row.status !== 'discontinued'))))
  const [to, setTo] = useState<RegistrationStatus | ''>(options[0] ?? '')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  const needsReason = to !== 'active' || row.status === 'completed'
  return (
    <Modal title={`Status — ${row.name}`} onClose={onClose}>
      <p className="section-hint" style={{ margin: '-8px 0 12px' }}>{row.regNo} · now <strong>{REG_STATUS_LABEL[row.status as RegistrationStatus] ?? row.status}</strong>{row.statusNote ? ` · ${row.statusNote}` : ''}</p>
      {!options.length ? <p className="section-hint">This status cannot be changed here{row.status === 'discontinued' ? ' (bringing a discontinued student back needs the manager’s approval)' : ''}.</p> : (
        <form onSubmit={(e) => {
          e.preventDefault()
          if (!to) return
          if (needsReason && note.trim().length < 3) return setError('Write the reason')
          start(async () => {
            const r = await transitionRegistrationAction({ registrationId: row.registrationId, to: to as 'active' | 'on_hold' | 'discontinued', note: note.trim() || undefined })
            if (!r.ok) return setError(r.error)
            onDone(`${row.name} → ${REG_STATUS_LABEL[to]}`)
          })
        }}>
          <div className="seg" role="radiogroup" aria-label="New status" style={{ flexWrap: 'wrap' }}>
            {options.map((s) => <button key={s} type="button" role="radio" aria-checked={to === s} className={to === s ? 'on' : ''} onClick={() => setTo(s)}>{s === 'active' ? 'Back to active' : REG_STATUS_LABEL[s]}</button>)}
          </div>
          <label className="full-label">Reason / remark{needsReason && <span className="required-mark">*</span>}
            <textarea rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} autoFocus
              placeholder={to === 'on_hold' ? 'e.g. Exams till 15 Dec, will rejoin after' : to === 'discontinued' ? 'e.g. Moved to another city' : 'e.g. Rejoined after exams'} /></label>
          <p className="section-hint" style={{ margin: '6px 0 0' }}>The reason shows under the status on Students and Registrations, and in the student’s details (Status history).</p>
          <Err msg={error} />
          <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={pending || !to}>{pending ? 'Saving…' : 'Save status'}</button></div>
        </form>
      )}
    </Modal>
  )
}
