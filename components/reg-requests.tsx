'use client'
// "Request registration": the telecaller's form on a lead (whom to ask, a note), and the counselor's
// "Registration requests" button with the list waiting in their branch, each opening the registration page.
// The admission counts for the one who asked in Team Progress (modules/enquiries/reg-requests.ts).
import { useEffect, useState, useTransition } from 'react'
import { UserPlus } from 'lucide-react'
import { cancelRegistrationRequestAction, registrationRequestsAction, requestRegistrationAction, requestRegistrationFormAction } from '@/app/actions'
import { RegisterButton } from '@/components/branch-gate'
import { Modal } from '@/components/modal'
import type { RegRequestRow } from '@/modules/enquiries/reg-requests'

const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })

/** On a lead: ask a counselor to register this person. */
export function RequestRegistrationForm({ enquiryId, name, onClose, onDone }: { enquiryId: string; name: string; onClose: () => void; onDone: (m: string) => void }) {
  const [form, setForm] = useState<{ branch: string; counselors: { id: string; name: string }[] } | null>(null)
  const [to, setTo] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  useEffect(() => { requestRegistrationFormAction(enquiryId).then((r) => (r.ok ? setForm(r.data!) : setError(r.error))) }, [enquiryId])
  const send = () => start(async () => {
    setError('')
    const r = await requestRegistrationAction({ enquiryId, counselorId: to || null, note: note.trim() || null })
    if (!r.ok) return setError(r.error)
    const who = form?.counselors.find((c) => c.id === to)?.name
    onDone(`Registration requested for ${name}${who ? ` from ${who}` : ` (any counselor of ${form?.branch ?? 'the branch'})`}. It counts for you once they register.`)
  })
  return (
    <Modal title={`Request registration — ${name}`} onClose={onClose}>
      <p className="section-hint" style={{ marginTop: 0 }}>The student is ready to join. A counselor registers them (fees, course, documents); the admission then counts for you in Team Progress.</p>
      {!form && !error && <p className="section-hint">Loading…</p>}
      {form && (
        <div className="form-grid" style={{ display: 'grid', gap: 12 }}>
          <label>Counselor ({form.branch})
            <select value={to} onChange={(e) => setTo(e.target.value)}>
              <option value="">Any counselor of the branch</option>
              {form.counselors.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <label>Note (optional)
            <textarea rows={3} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Coming tomorrow 11 am, wants the weekend batch, fee agreed ₹18,000" />
          </label>
        </div>
      )}
      {error && <p role="alert" style={{ color: '#dc2626', fontSize: 12, marginTop: 10 }}>{error}</p>}
      <div className="modal-actions">
        <button type="button" className="button secondary" onClick={onClose}>Cancel</button>
        <button type="button" className="button primary" disabled={pending || !form} onClick={send}><UserPlus size={14} /> {pending ? 'Sending…' : 'Request registration'}</button>
      </div>
    </Modal>
  )
}

/** The one who asked takes it back. */
export function cancelRegistrationRequest(enquiryId: string) {
  return cancelRegistrationRequestAction(enquiryId)
}

/** For whoever registers: the requests waiting in their branch, with Register on each. */
export function RegistrationRequestsButton({ refresh, needsBranch }: { /** head office in "All branches" */ needsBranch: boolean; /** loads the list again when this changes: the page's own rows, new after a branch switch */ refresh?: unknown }) {
  const [rows, setRows] = useState<RegRequestRow[] | null>(null)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    let live = true // an answer for the branch before the switch is dropped
    registrationRequestsAction().then((r) => { if (live && r.ok) setRows(r.data ?? []) })
    return () => { live = false }
  }, [refresh])
  if (!rows?.length) return null
  const mine = rows.filter((r) => r.toMe).length
  return (
    <>
      <button type="button" className="button primary" onClick={() => setOpen(true)} title="Students telecallers asked you to register">
        <UserPlus size={16} /> Registration requests · {rows.length}{mine ? ` (${mine} to you)` : ''}
      </button>
      {open && (
        <Modal title={`Registration requests · ${rows.length}`} onClose={() => setOpen(false)} wide>
          <p className="section-hint" style={{ marginTop: 0 }}>A telecaller or the RM team brought these students in and asked for them to be registered. Register opens the registration page with the lead filled in; the admission counts for the one who asked in Team Progress.</p>
          <div className="table-scroll"><table>
            <thead><tr><th>Student</th>{needsBranch && <th>Branch</th>}<th>Course</th><th>Requested by</th><th>For</th><th>Note</th><th /></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.enquiryId} style={r.toMe ? { background: '#f0fdf4' } : undefined}>
                  <td><strong>{r.name}</strong><small>{r.phone ?? ''}</small></td>
                  {needsBranch && <td>{r.branch}</td>}
                  <td>{r.course ?? '—'}</td>
                  <td>{r.by}<small>{when(r.at)}</small></td>
                  <td>{r.toMe ? 'You' : r.to ?? `Any (${r.branch})`}</td>
                  <td style={{ maxWidth: 260, whiteSpace: 'normal' }}>{r.note ?? '—'}</td>
                  <td><RegisterButton href={`/registrations/new?enquiry=${r.enquiryId}`} switchTo={needsBranch ? r.branchId : null} branch={r.branch}><UserPlus size={14} /> Register</RegisterButton></td>
                </tr>
              ))}
            </tbody>
          </table></div>
          <div className="modal-actions"><button type="button" className="button secondary" onClick={() => setOpen(false)}>Close</button></div>
        </Modal>
      )}
    </>
  )
}
