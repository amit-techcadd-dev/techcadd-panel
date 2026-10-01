'use client'
// Roles & permissions: one card per area, a row per role, a tick per thing the role may do. Super admin only.
import { useState, useTransition } from 'react'
import { Lock, Pencil, Plus, Trash2 } from 'lucide-react'
import { deleteRoleAction, saveRoleAction } from '@/app/actions'
import { Err, Modal } from '@/components/modal'
import { ACTIONS, CATALOG, RESOURCES } from '@/lib/auth/permissions'
import type { RoleRow } from '@/modules/roles/service'

type Details = { key: string | null; name: string; description: string }

export function RolesPanel({ roles, canEdit, notify }: { roles: RoleRow[]; canEdit: boolean; notify: (m: string) => void }) {
  // Unsaved ticks, per role key. A role is only in here once one of its boxes was changed.
  const [drafts, setDrafts] = useState<Record<string, string[]>>({})
  const [details, setDetails] = useState<Details | null>(null)
  const [error, setError] = useState('')
  const [modalError, setModalError] = useState('')
  const [pending, start] = useTransition()

  const permsOf = (r: RoleRow) => drafts[r.key] ?? r.permissions
  const changed = roles.filter((r) => drafts[r.key])
  const toggle = (r: RoleRow, perm: string, on: boolean) => {
    const next = on ? [...new Set([...permsOf(r), perm])] : permsOf(r).filter((p) => p !== perm)
    const same = next.length === r.permissions.length && next.every((p) => r.permissions.includes(p))
    setDrafts((d) => { const { [r.key]: _old, ...rest } = d; return same ? rest : { ...rest, [r.key]: next } })
  }

  const saveTicks = () => start(async () => {
    for (const r of changed) {
      const res = await saveRoleAction({ key: r.key, name: r.name, description: r.description ?? '', permissions: drafts[r.key] })
      if (!res.ok) return setError(`${r.name}: ${res.error}`)
      setDrafts((d) => { const { [r.key]: _done, ...rest } = d; return rest })
    }
    setError(''); notify(changed.length === 1 ? `Role saved: ${changed[0].name}` : `${changed.length} roles saved`)
  })

  const saveDetails = () => start(async () => {
    if (!details) return
    const role = roles.find((r) => r.key === details.key)
    const res = await saveRoleAction({ key: details.key, name: details.name, description: details.description, permissions: role ? permsOf(role) : ['catalog:read'] })
    if (!res.ok) return setModalError(res.error)
    if (role) setDrafts((d) => { const { [role.key]: _done, ...rest } = d; return rest })
    setDetails(null); notify(`Role saved: ${details.name}`)
  })
  const remove = (role: RoleRow) => start(async () => {
    const res = await deleteRoleAction(role.key)
    if (!res.ok) return setModalError(res.error)
    setDetails(null); notify(`Role deleted: ${role.name}`)
  })
  const open = (d: Details) => { setModalError(''); setDetails(d) }
  const editingRole = roles.find((r) => r.key === details?.key)

  return (
    <section className="page-container table-page">
      <div className="page-heading">
        <div><p className="eyebrow">Administration / Roles &amp; permissions</p><h1>Roles &amp; permissions</h1>
          <p className="subheading">What each role may do. A person with several roles gets all of them. Changes apply immediately.</p></div>
        <div className="heading-actions">{canEdit && <button className="button primary" onClick={() => open({ key: null, name: '', description: '' })}><Plus size={17} /> New role</button>}</div>
      </div>

      {RESOURCES.map((res) => {
        const actions = ACTIONS.filter((a) => CATALOG[res].actions[a])
        return (
          <div className="panel rp-card" key={res}>
            <div className="rp-scroll">
              <div className="rp-grid" style={{ gridTemplateColumns: `minmax(190px, 1.3fr) repeat(${actions.length}, minmax(130px, 1fr))` }}>
                <div className="rp-head rp-area">{CATALOG[res].label}</div>
                {actions.map((a) => <div className="rp-head" key={a}>{CATALOG[res].actions[a]}</div>)}
                {roles.map((r) => {
                  const locked = !canEdit || r.locked
                  return (
                    <div className="rp-row" key={r.key}>
                      <div className="rp-role">
                        {canEdit && !r.locked
                          ? <button onClick={() => open({ key: r.key, name: r.name, description: r.description ?? '' })} title="Rename or delete this role">{r.name}<Pencil size={12} /></button>
                          : <span title={r.kind === 'super' ? 'Super Admin always has every permission in every branch' : r.locked ? 'This role cannot be changed' : undefined}>{r.name}{r.locked && <Lock size={12} />}</span>}
                        {drafts[r.key] && <em>edited</em>}
                      </div>
                      {actions.map((a) => {
                        const perm = `${res}:${a}`
                        return (
                          <div className="rp-cell" key={a}>
                            <input type="checkbox" aria-label={`${r.name} — ${CATALOG[res].label}: ${CATALOG[res].actions[a]}`} checked={r.kind === 'super' ? true : permsOf(r).includes(perm)} disabled={locked || pending} onChange={(e) => toggle(r, perm, e.target.checked)} />
                          </div>
                        )
                      })}
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        )
      })}

      {(changed.length > 0 || error) && (
        <div className="rp-savebar" role="status">
          <span>{error ? <strong className="text-red">{error}</strong> : <><strong>{changed.length}</strong> role{changed.length === 1 ? '' : 's'} changed: {changed.map((r) => r.name).join(', ')}</>}</span>
          <div>
            <button className="button secondary" disabled={pending} onClick={() => { setDrafts({}); setError('') }}>Discard</button>
            <button className="button primary" disabled={pending || !changed.length} onClick={saveTicks}>{pending ? 'Saving…' : 'Save changes'}</button>
          </div>
        </div>
      )}

      {details && (
        <Modal title={details.key ? 'Edit role' : 'New role'} onClose={() => setDetails(null)}>
          <div className="form-grid" style={{ gridTemplateColumns: '1fr' }}>
            <label><span>Role name<span className="required-mark">*</span></span><input value={details.name} autoFocus onChange={(e) => setDetails({ ...details, name: e.target.value })} placeholder="e.g. Telecaller" /></label>
            <label>What this role is for<input value={details.description} onChange={(e) => setDetails({ ...details, description: e.target.value })} /></label>
          </div>
          {!details.key && <p className="section-hint" style={{ margin: '12px 0 0' }}>The role starts with no permissions except seeing courses. Tick what it may do after creating it.</p>}
          {editingRole && <p className="section-hint" style={{ margin: '12px 0 0' }}>{editingRole.users} user{editingRole.users === 1 ? '' : 's'} hold this role{editingRole.isSystem ? ' · built-in role' : ' · custom role'}.</p>}
          <Err msg={modalError} />
          <div className="modal-actions" style={{ justifyContent: 'space-between' }}>
            <div>{editingRole && !editingRole.isSystem && <button className="button secondary" disabled={pending} onClick={() => remove(editingRole)}><Trash2 size={14} /> Delete role</button>}</div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="button secondary" onClick={() => setDetails(null)}>Cancel</button>
              <button className="button primary" disabled={pending} onClick={saveDetails}>{pending ? 'Saving…' : details.key ? 'Save changes' : 'Create role'}</button>
            </div>
          </div>
        </Modal>
      )}
    </section>
  )
}
