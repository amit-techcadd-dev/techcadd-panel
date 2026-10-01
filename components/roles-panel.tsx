'use client'
// Roles & permissions: pick a role on the left, tick what it may do on the right. Super admin only.
import { useState, useTransition } from 'react'
import { Lock, Plus, Trash2 } from 'lucide-react'
import { deleteRoleAction, saveRoleAction } from '@/app/actions'
import { ACTIONS, CATALOG, RESOURCES, type Action } from '@/lib/auth/permissions'
import type { RoleRow } from '@/modules/roles/service'

const ACTION_LABEL: Record<Action, string> = { read: 'See', create: 'Add', update: 'Edit', approve: 'Approve / issue', delete: 'Delete', clear: 'Clear', assign: 'Assign' }

export function RolesPanel({ roles, canEdit, notify }: { roles: RoleRow[]; canEdit: boolean; notify: (m: string) => void }) {
  const [selected, setSelected] = useState<string>(roles[0]?.key ?? '')
  const [draft, setDraft] = useState<{ key: string | null; name: string; description: string; permissions: string[] } | null>(null)
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  const role = roles.find((r) => r.key === selected)
  const editing = draft ?? (role ? { key: role.key, name: role.name, description: role.description ?? '', permissions: role.permissions } : null)
  const readOnly = !canEdit || (role?.locked && !draft) || false
  const dirty = !!draft

  const pick = (key: string) => { setSelected(key); setDraft(null); setError('') }
  const toggle = (perm: string, on: boolean) => {
    if (!editing || readOnly) return
    const permissions = on ? [...new Set([...editing.permissions, perm])] : editing.permissions.filter((p) => p !== perm)
    setDraft({ ...editing, permissions })
  }
  const save = () => start(async () => {
    if (!editing) return
    const r = await saveRoleAction({ key: editing.key, name: editing.name, description: editing.description, permissions: editing.permissions })
    if (!r.ok) return setError(r.error)
    setError(''); setDraft(null); setSelected(r.data!); notify(`Role saved: ${editing.name}`)
  })

  return (
    <section className="page-container table-page">
      <div className="page-heading">
        <div><p className="eyebrow">Administration / Roles &amp; permissions</p><h1>Roles &amp; permissions</h1>
          <p className="subheading">What each role may do. A person with several roles gets all of them. Changes apply immediately.</p></div>
        <div className="heading-actions">{canEdit && <button className="button primary" onClick={() => { setSelected(''); setDraft({ key: null, name: '', description: '', permissions: ['catalog:read'] }); setError('') }}><Plus size={17} /> New role</button>}</div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(200px, 260px) 1fr', gap: 14, alignItems: 'start' }}>
        <div className="panel" style={{ padding: 8 }}>
          {roles.map((r) => (
            <button key={r.key} onClick={() => pick(r.key)} style={{ display: 'flex', width: '100%', justifyContent: 'space-between', alignItems: 'center', gap: 8, padding: '9px 10px', border: 0, borderRadius: 6, background: r.key === selected ? '#eff6ff' : 'transparent', textAlign: 'left', fontSize: 11 }}>
              <span><strong style={{ color: '#26334a' }}>{r.name}</strong>{r.locked && <Lock size={10} style={{ marginLeft: 4, color: '#9aa6b5' }} />}<br /><span style={{ color: '#8b98aa' }}>{r.users} user{r.users === 1 ? '' : 's'}{r.isSystem ? '' : ' · custom'}</span></span>
            </button>
          ))}
        </div>
        {editing ? (
          <div className="panel">
            <div className="form-grid" style={{ marginBottom: 12 }}>
              <label>Role name<span className="required-mark">*</span><input value={editing.name} disabled={readOnly} onChange={(e) => setDraft({ ...editing, name: e.target.value })} placeholder="e.g. Telecaller" /></label>
              <label>What this role is for<input value={editing.description} disabled={readOnly} onChange={(e) => setDraft({ ...editing, description: e.target.value })} /></label>
            </div>
            {role?.locked && !draft && <p className="section-hint" style={{ margin: '0 0 10px' }}>{role.kind === 'super' ? 'Super Admin always has every permission in every branch.' : 'Students only ever see their own portal.'} This role cannot be changed.</p>}
            <div className="table-scroll">
              <table style={{ minWidth: 720 }}>
                <thead><tr><th>Area</th>{ACTIONS.map((a) => <th key={a} style={{ textAlign: 'center' }}>{ACTION_LABEL[a]}</th>)}</tr></thead>
                <tbody>
                  {RESOURCES.map((res) => (
                    <tr key={res}>
                      <td><strong style={{ color: '#354259' }}>{CATALOG[res].label}</strong></td>
                      {ACTIONS.map((a) => {
                        const meaning = CATALOG[res].actions[a]
                        const perm = `${res}:${a}`
                        return <td key={a} style={{ textAlign: 'center' }}>{meaning ? <input type="checkbox" title={meaning} aria-label={`${CATALOG[res].label}: ${meaning}`} checked={role?.kind === 'super' && !draft ? true : editing.permissions.includes(perm)} disabled={readOnly} onChange={(e) => toggle(perm, e.target.checked)} /> : null}</td>
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {error && <p role="alert" style={{ color: '#dc2626', fontSize: 11, marginTop: 10 }}>{error}</p>}
            {canEdit && !readOnly && (
              <div className="modal-actions" style={{ justifyContent: 'space-between' }}>
                <div>{role && !role.isSystem && !draft && <button className="button secondary" disabled={pending} onClick={() => start(async () => { const r = await deleteRoleAction(role.key); if (!r.ok) return setError(r.error); notify(`Role deleted: ${role.name}`); setSelected('') })}><Trash2 size={14} /> Delete role</button>}</div>
                <div style={{ display: 'flex', gap: 8 }}>
                  {dirty && <button className="button secondary" onClick={() => { setDraft(null); setError(''); if (!role) setSelected(roles[0]?.key ?? '') }}>Discard</button>}
                  <button className="button primary" disabled={pending || !dirty} onClick={save}>{pending ? 'Saving…' : editing.key ? 'Save changes' : 'Create role'}</button>
                </div>
              </div>
            )}
          </div>
        ) : <div className="panel" style={{ padding: 24, color: '#8b98aa', fontSize: 12 }}>Pick a role.</div>}
      </div>
    </section>
  )
}
