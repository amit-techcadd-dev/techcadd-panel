'use client'

import { useState, useTransition } from 'react'
import { Plus } from 'lucide-react'
import { createUserAction, resetUserPasswordAction, setUserActiveAction } from '@/app/actions'
import { Err, Modal } from '@/components/modal'
import type { StaffRow } from '@/modules/users/service'

const ROLE_LABEL: Record<string, string> = {
  super_admin: 'Super Admin', branch_manager: 'Branch Manager', counselor: 'Counselor', front_desk: 'Front Desk',
  accountant: 'Accountant', trainer: 'Trainer', student: 'Student',
}

export function UsersPanel({ rows, branches, isSuper, canCreate, canEdit, currentUserId, actingBranchId, notify }: {
  rows: StaffRow[]; branches: { id: string; code: string; name: string }[]; isSuper: boolean; canCreate: boolean; canEdit: boolean
  currentUserId: string; actingBranchId: string | null; notify: (m: string) => void
}) {
  const [adding, setAdding] = useState(false)
  const [created, setCreated] = useState<{ email: string; tempPassword: string } | null>(null)
  const [pending, start] = useTransition()
  const [resetInfo, setResetInfo] = useState<{ email: string; tempPassword: string } | null>(null)
  const roles = isSuper ? ['branch_manager', 'counselor', 'front_desk', 'accountant', 'trainer', 'super_admin'] : ['counselor', 'front_desk', 'accountant', 'trainer']

  return (
    <section className="page-container table-page">
      <div className="page-heading">
        <div><p className="eyebrow">Administration / Users &amp; staff</p><h1>Users &amp; staff</h1><p className="subheading">Each person gets a login, a role and a branch. Access follows the role automatically.</p></div>
        <div className="heading-actions">{canCreate && <button className="button primary" onClick={() => setAdding(true)}><Plus size={17} /> Add staff</button>}</div>
      </div>
      <div className="panel table-panel">
        <div className="table-scroll">
          <table>
            <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Branch</th><th>Status</th><th /></tr></thead>
            <tbody>
              {rows.map((u) => (
                <tr key={u.id}>
                  <td><strong>{u.name}</strong></td>
                  <td>{u.email}</td>
                  <td>{u.roles.map((r) => ROLE_LABEL[r] ?? r).join(', ')}</td>
                  <td>{u.branchCode ? `${u.branchCode} — ${u.branchName}` : 'Head office'}</td>
                  <td><span className={`status-badge ${u.isActive ? 'status-green' : 'status-slate'}`}><span className="status-dot" />{u.isActive ? 'Active' : 'Inactive'}</span></td>
                  <td>{canEdit && u.id !== currentUserId && (<>
                    <button className="filter-button" style={{ marginRight: 6 }} disabled={pending} onClick={() => start(async () => { const r = await resetUserPasswordAction(u.id); if (r.ok) setResetInfo(r.data!); else notify(r.error) })}>Reset password</button>
                    <button className="filter-button" disabled={pending} onClick={() => start(async () => { const r = await setUserActiveAction(u.id, !u.isActive); notify(r.ok ? (u.isActive ? 'User deactivated' : 'User activated') : r.error) })}>{u.isActive ? 'Deactivate' : 'Activate'}</button>
                  </>)}</td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={6} style={{ textAlign: 'center', padding: 28, color: '#8b98aa' }}>No staff yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
      {adding && <StaffForm roles={roles} branches={branches} isSuper={isSuper} defaultBranch={actingBranchId} onClose={() => setAdding(false)} onCreated={(c) => { setAdding(false); setCreated(c) }} />}
      {resetInfo && (
        <Modal title="Password reset" onClose={() => setResetInfo(null)}>
          <p className="section-hint" style={{ margin: '-8px 0 12px' }}>Give <strong>{resetInfo.email}</strong> this one-time password. They will be asked to choose their own at next sign-in, and any open session of theirs has been signed out.</p>
          <div className="review-card"><code style={{ fontSize: 14, userSelect: 'all' }}>{resetInfo.tempPassword}</code></div>
          <div className="modal-actions"><button className="button primary" onClick={() => setResetInfo(null)}>Done</button></div>
        </Modal>
      )}
      {created && (
        <Modal title="Staff account created" onClose={() => setCreated(null)}>
          <p className="section-hint" style={{ margin: '-8px 0 12px' }}>Share this temporary password with <strong>{created.email}</strong> now. It is shown only once and is stored encrypted.</p>
          <div className="review-card" style={{ justifyContent: 'space-between' }}><code style={{ fontSize: 14, userSelect: 'all' }}>{created.tempPassword}</code></div>
          <div className="modal-actions"><button className="button primary" onClick={() => setCreated(null)}>Done</button></div>
        </Modal>
      )}
    </section>
  )
}

function StaffForm({ roles, branches, isSuper, defaultBranch, onClose, onCreated }: {
  roles: string[]; branches: { id: string; code: string; name: string }[]; isSuper: boolean; defaultBranch: string | null
  onClose: () => void; onCreated: (c: { email: string; tempPassword: string }) => void
}) {
  const [role, setRole] = useState(roles[0])
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    start(async () => {
      const res = await createUserAction({ name: String(fd.get('name') ?? ''), email: String(fd.get('email') ?? ''), role: role as never, branchId: String(fd.get('branch') ?? '') || null })
      if (!res.ok) return setError(res.error)
      onCreated(res.data!)
    })
  }
  return (
    <Modal title="Add staff" onClose={onClose}>
      <form onSubmit={submit}>
        <div className="form-grid">
          <label>Full name<span className="required-mark">*</span><input name="name" required /></label>
          <label>Email<span className="required-mark">*</span><input name="email" type="email" required autoComplete="off" /></label>
          <label>Role<span className="required-mark">*</span><select value={role} onChange={(e) => setRole(e.target.value)}>{roles.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select></label>
          {isSuper && role !== 'super_admin' && (
            <label>Branch<span className="required-mark">*</span><select name="branch" required defaultValue={defaultBranch ?? ''}><option value="" disabled>Select branch</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.code} — {b.name}</option>)}</select></label>
          )}
        </div>
        <Err msg={error} />
        <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={pending}>{pending ? 'Creating…' : 'Create account'}</button></div>
      </form>
    </Modal>
  )
}
