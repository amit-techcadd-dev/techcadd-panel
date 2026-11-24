'use client'
// Apply for a leave: oneself (My HR) or, for HR, someone of the branch (Leaves). The server counts the working days
// (weekly off and holidays left out) and checks the paid-leave balance; its message is shown as it is.
import { useState, useTransition } from 'react'
import { applyLeaveAction } from '@/app/hr-leave-actions'
import { DateInput } from '@/components/date-input'
import { Err, Modal } from '@/components/modal'

export type LeaveEmployee = { userId: string; name: string; empCode: string }
export type LeaveTypeOpt = { id: string; name: string; paid: boolean; /** one's own days left of it (null = no limit / not known) */ left?: number | null }

export function LeaveApplyForm({ today, employees, types, onClose, onDone }: {
  today: string
  /** the kinds of leave (with one's own days left, when applying for oneself) */
  types: LeaveTypeOpt[]
  /** HR applying for someone: the people to pick from. Absent = for oneself. */
  employees?: LeaveEmployee[]
  onClose: () => void
  onDone: (msg: string) => void
}) {
  const [f, setF] = useState({ userId: '', fromDay: today, toDay: today, halfDay: false, leaveTypeId: types[0]?.id ?? '', reason: '' })
  const picked = types.find((t) => t.id === f.leaveTypeId)
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  const forOthers = !!employees
  const submit = () => start(async () => {
    setErr('')
    if (forOthers && !f.userId) return setErr('Choose the employee')
    const r = await applyLeaveAction({ userId: forOthers ? f.userId : null, fromDay: f.fromDay, toDay: f.halfDay ? f.fromDay : f.toDay, halfDay: f.halfDay, leaveTypeId: f.leaveTypeId, reason: f.reason })
    if (!r.ok) return setErr(r.error)
    const d = r.data?.days ?? 0
    onDone(`Leave applied: ${d} working day${d === 1 ? '' : 's'}${forOthers ? '' : '. HR will approve or turn it down.'}`)
  })
  return (
    <Modal title={forOthers ? 'Apply a leave for an employee' : 'Apply for leave'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); submit() }}>
        <div className="wl-form">
          {forOthers && <label className="wide">Employee<span className="required-mark">*</span>
            <select required value={f.userId} onChange={(e) => setF({ ...f, userId: e.target.value })}>
              <option value="">Choose…</option>
              {employees!.map((x) => <option key={x.userId} value={x.userId}>{x.name} ({x.empCode})</option>)}
            </select></label>}
          <label>Kind of leave<span className="required-mark">*</span>
            <select required value={f.leaveTypeId} onChange={(e) => setF({ ...f, leaveTypeId: e.target.value })}>
              {types.map((t) => <option key={t.id} value={t.id}>{t.name}{t.paid ? '' : ' (unpaid)'}{!forOthers && typeof t.left === 'number' ? ` · ${t.left} left` : ''}</option>)}
            </select>
            {!forOthers && typeof picked?.left === 'number' && <small className="reg-note">{picked.left} day{picked.left === 1 ? '' : 's'} of {picked.name} left this year</small>}
          </label>
          <label className="checkbox-row" style={{ alignSelf: 'end' }}><input type="checkbox" checked={f.halfDay} onChange={(e) => setF({ ...f, halfDay: e.target.checked, toDay: e.target.checked ? f.fromDay : f.toDay })} /> Half day</label>
          <label>{f.halfDay ? 'Day' : 'From'}<span className="required-mark">*</span><DateInput type="date" required value={f.fromDay} onChange={(e) => setF({ ...f, fromDay: e.target.value, toDay: e.target.value > f.toDay || f.halfDay ? e.target.value : f.toDay })} /></label>
          {!f.halfDay && <label>To<span className="required-mark">*</span><DateInput type="date" required value={f.toDay} min={f.fromDay} onChange={(e) => setF({ ...f, toDay: e.target.value })} /></label>}
          <label className="wide">Reason<span className="required-mark">*</span><textarea required rows={3} minLength={3} maxLength={1000} value={f.reason} placeholder="e.g. family function, unwell, personal work" onChange={(e) => setF({ ...f, reason: e.target.value })} /></label>
          <small className="reg-note wide">Weekly off days and holidays inside the dates are not counted. A leave needs enough days of its kind left this year; otherwise pick another kind (e.g. Unpaid Leave).</small>
        </div>
        <Err msg={err} />
        <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={pending}>{pending ? 'Applying…' : 'Apply'}</button></div>
      </form>
    </Modal>
  )
}

const fmt = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
/** "3 Nov 2026", "3 Nov 2026 to 5 Nov 2026", "3 Nov 2026 (half day)". */
export const leaveDates = (l: { fromDay: string; toDay: string; halfDay: boolean }) => (l.halfDay ? `${fmt(l.fromDay)} (half day)` : l.fromDay === l.toDay ? fmt(l.fromDay) : `${fmt(l.fromDay)} to ${fmt(l.toDay)}`)
export const STATUS_TONE: Record<string, string> = { pending: 'text-amber', approved: 'text-green', rejected: 'text-red', cancelled: '' }
export const STATUS_LABEL: Record<string, string> = { pending: 'Waiting', approved: 'Approved', rejected: 'Turned down', cancelled: 'Cancelled' }
