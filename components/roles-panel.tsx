'use client'
// Roles & permissions: pick a role on the left, tick what it may do on the right, area by area. Super admin only.
import { DeleteButton } from '@/components/delete-button'
import { useState, useTransition } from 'react'
import { Info, LayoutList, Lock, Pencil, Plus, Trash2, Users } from 'lucide-react'
import { deleteRoleAction, saveRoleAction, setRoleLeadSourcesAction } from '@/app/actions'
import { Err, Modal } from '@/components/modal'
import { getRoleNavAction } from '@/app/nav-actions'
import { NavEditor } from '@/components/nav-editor'
import { ICON } from '@/components/panel-shell'
import { arrangeNav, modulesForRole, type NavGroup } from '@/lib/panel/nav-layout'
import type { ModuleKey } from '@/lib/panel/modules'
import { ACTIONS, CATALOG, HEAD_LOGIN_ONLY, PERM_GROUPS, PERM_HELP, withRequired, type Resource } from '@/lib/auth/permissions'
import type { RoleRow } from '@/modules/roles/service'

type Details = { key: string | null; name: string; description: string; noBranch: boolean }

const GROUPS = PERM_GROUPS
const actionsOf = (res: Resource) => ACTIONS.filter((a) => CATALOG[res].actions[a])
const TOTAL = GROUPS.reduce((n, g) => n + g.areas.reduce((m, res) => m + actionsOf(res).length, 0), 0)
// Outside logins never open the staff panel, so they hold no ticks: what they get is fixed by their portal, always
// limited to their own records.
const PORTAL: Record<string, { where: string; gets: string[] }> = {
  campus_contact: { where: 'Campus Connect portal (/campus), only their own college', gets: [
    'Dashboard and their college profile (changes wait for head office to approve)', 'Book an activity and follow the request: approved, confirmed, rescheduled or rejected',
    'Booking calendar with the dates that are free', 'Placement & recruitment drives, the training & technology catalogue',
    'Their bookings and activity history, certificates & documents', 'Feedback, notices, and messages to their relationship manager',
    'Never: students, fees, leads, other colleges or anything of the staff panel'] },
  b2b_partner: { where: 'Partner portal (/partner), only their own records', gets: [
    'Overview of what they earned and what was paid out', 'Send leads (one by one or a sheet) and follow each lead’s progress',
    'Their students who joined and the fees those students paid (their commission is worked out from it)', 'Their payouts with the proof',
    'Never: other partners’ leads, other students, or anything of the staff panel'] },
}

export function RolesPanel({ roles, canEdit, sources = [], notify }: { roles: RoleRow[]; canEdit: boolean; sources?: { id: string; value: string }[]; notify: (m: string) => void }) {
  // Unsaved ticks, per role key. A role is only in here once one of its boxes was changed.
  const [drafts, setDrafts] = useState<Record<string, string[]>>({})
  const [selected, setSelected] = useState<string | undefined>(() => (roles.find((r) => !r.locked) ?? roles[0])?.key)
  const [help, setHelp] = useState<Resource | null>(null)
  const [guide, setGuide] = useState(false)
  const [details, setDetails] = useState<Details | null>(null)
  const [error, setError] = useState('')
  const [modalError, setModalError] = useState('')
  const [pending, start] = useTransition()

  const permsOf = (r: RoleRow) => drafts[r.key] ?? r.permissions
  const has = (r: RoleRow, perm: string) => r.kind === 'super' || permsOf(r).includes(perm)
  const countOf = (r: RoleRow) => (r.kind === 'super' ? TOTAL : permsOf(r).length)
  const countText = (r: RoleRow) => (PORTAL[r.key] ? 'Portal login' : `${countOf(r)} of ${TOTAL} permissions`)
  const changed = roles.filter((r) => drafts[r.key])
  // "See" comes with any other tick in the area; taking "See" away clears the area.
  const toggle = (r: RoleRow, res: Resource, action: string, on: boolean) => {
    const perm = `${res}:${action}`
    const next = on ? withRequired([...permsOf(r), perm]) : permsOf(r).filter((p) => (action === 'read' ? !p.startsWith(`${res}:`) : p !== perm))
    const same = next.length === r.permissions.length && next.every((p) => r.permissions.includes(p))
    setDrafts((d) => { const { [r.key]: _old, ...rest } = d; return same ? rest : { ...rest, [r.key]: next } })
  }

  // one click for a whole area: every tick of it on (or all off)
  const setArea = (r: RoleRow, res: Resource, on: boolean) => {
    const area = actionsOf(res).map((a) => `${res}:${a}`)
    const next = on ? withRequired([...new Set([...permsOf(r), ...area])]) : permsOf(r).filter((p) => !p.startsWith(`${res}:`))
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
    const res = await saveRoleAction({ key: details.key, name: details.name, description: details.description, noBranch: details.noBranch, permissions: role ? permsOf(role) : ['catalog:read'] })
    if (!res.ok) return setModalError(res.error)
    if (role) setDrafts((d) => { const { [role.key]: _done, ...rest } = d; return rest })
    else setSelected(res.data)
    setDetails(null); notify(`Role saved: ${details.name}`)
  })
  const remove = (role: RoleRow) => start(async () => {
    const res = await deleteRoleAction(role.key)
    if (!res.ok) return setModalError(res.error)
    setDetails(null); notify(`Role deleted: ${role.name}`)
  })
  const open = (d: Details) => { setModalError(''); setDetails(d) }
  const editingRole = roles.find((r) => r.key === details?.key)
  const role = roles.find((r) => r.key === selected) ?? roles[0]
  const locked = !canEdit || !role || role.locked

  return (
    <section className="page-container table-page">
      <div className="page-heading">
        <div><p className="eyebrow">Administration / Roles &amp; permissions</p>
          <h1 className="rp-title">Roles &amp; permissions<button type="button" className="rp-info" aria-expanded={guide} aria-label="How roles and permissions work" title="How this works" onClick={() => setGuide(!guide)}><Info size={18} /></button></h1>
          <p className="subheading">What each role may do. A person with several roles gets all of them. Changes apply immediately.</p></div>
        <div className="heading-actions">{canEdit && <button className="button primary" onClick={() => open({ key: null, name: '', description: '', noBranch: false })}><Plus size={17} /> New role</button>}</div>
      </div>

      {guide && (
        <div className="panel rp-guide">
          <strong>How roles and permissions work</strong>
          <ul>
            <li>A <b>role</b> is a job, such as Counselor or Accountant. Every staff login holds one or more roles.</li>
            <li>A <b>permission</b> is one tick: one thing the role may do in one area of the panel. No tick means that button or page is not available.</li>
            <li>A person with several roles can do everything any of their roles allows.</li>
            <li><b>See</b> comes first: ticking anything in an area also ticks its “See”, and removing “See” clears the whole area.</li>
            <li>Staff work inside their own branch. Only Super Admin works across every branch.</li>
            <li>Super Admin and Student are fixed and cannot be changed. Built-in roles can be changed but not deleted; a role you created can be deleted once nobody holds it.</li>
            <li>Press the <Info size={13} /> next to an area to read what each of its ticks allows.</li>
          </ul>
        </div>
      )}

      <div className="rp-layout">
        <aside className="panel rp-list" aria-label="Roles">
          <h2>{roles.length} roles</h2>
          {roles.map((r) => (
            <button type="button" key={r.key} className={`rp-item${r.key === role?.key ? ' active' : ''}`} aria-current={r.key === role?.key} onClick={() => setSelected(r.key)}>
              <span><strong>{r.name}</strong><small>{r.users} user{r.users === 1 ? '' : 's'} · {countText(r)}</small></span>
              {drafts[r.key] && <em className="rp-edited">edited</em>}
              {r.locked && <Lock size={13} />}
            </button>
          ))}
        </aside>

        {role && (
          <div className="rp-detail">
            <div className="panel rp-top">
              <div>
                <h2>{role.name}</h2>
                {role.description && <p>{role.description}</p>}
                <div className="rp-chips">
                  <span className="status-badge status-blue"><Users size={12} /> {role.users} user{role.users === 1 ? '' : 's'}</span>
                  <span className="status-badge status-slate">{role.isSystem ? 'Built-in role' : 'Custom role'}</span>
                  <span className="status-badge status-slate">{countText(role)}</span>
                  {role.noBranch && <span className="status-badge status-green" title="A login holding only roles like this needs no branch: it works for the whole institute">Works without a branch</span>}
                  {drafts[role.key] && <em className="rp-edited">unsaved changes</em>}
                </div>
                {role.locked && <p className="rp-note"><Lock size={14} /> {role.kind === 'super' ? 'Super Admin always has every permission in every branch. It cannot be changed.'
                  : PORTAL[role.key] ? 'An outside login: it never opens the staff panel, so it has no ticks here. What it gets is fixed by its portal, below.' : 'This role is fixed and cannot be changed.'}</p>}
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {canEdit && !PORTAL[role.key] && role.kind !== 'student' && <RoleMenuButton role={role} notify={notify} />}
                {canEdit && !role.locked && <button className="button secondary" onClick={() => open({ key: role.key, name: role.name, description: role.description ?? '', noBranch: role.noBranch })}><Pencil size={14} /> Edit role</button>}
              </div>
            </div>

            {PORTAL[role.key] && (
              <div className="panel rp-group">
                <header><h3>What this login gets</h3><span>{PORTAL[role.key].where}</span></header>
                <ul className="rp-portal">{PORTAL[role.key].gets.map((g) => <li key={g} className={g.startsWith('Never') ? 'never' : ''}>{g}</li>)}</ul>
              </div>
            )}

            {!PORTAL[role.key] && GROUPS.map((g) => (
              <div className="panel rp-group" key={g.title}>
                <header><h3>{g.title}</h3><span>{g.hint}</span></header>
                {g.areas.map((res) => {
                  const actions = actionsOf(res)
                  const ticked = actions.filter((a) => has(role, `${res}:${a}`)).length
                  return (
                    <div className="rp-area" key={res}>
                      <div className="rp-area-name">
                        {CATALOG[res].label}
                        <button type="button" className="rp-info" aria-expanded={help === res} aria-label={`What is ${CATALOG[res].label}?`} title="What is this?" onClick={() => setHelp(help === res ? null : res)}><Info size={15} /></button>
                        <small>{ticked} of {actions.length}</small>
                        {!locked && <button type="button" className="rp-info" style={{ fontSize: 11, width: 'auto', padding: '0 6px' }} disabled={pending} title={ticked === actions.length ? 'Take every tick of this area away' : 'Give every tick of this area at once'} onClick={() => setArea(role, res, ticked !== actions.length)}>{ticked === actions.length ? 'Clear' : 'Tick all'}</button>}
                      </div>
                      <div className="rp-ticks">
                        {actions.map((a) => {
                          const on = has(role, `${res}:${a}`)
                          return (
                            <label className={`rp-tick${on ? ' on' : ''}`} key={a} title={`${PERM_HELP[res].actions[a]}${HEAD_LOGIN_ONLY.has(`${res}:${a}`) ? ' — Works only for the head office login (Super Admin): for any other role this tick does nothing.' : ''}`}>
                              <input type="checkbox" aria-label={`${role.name} — ${CATALOG[res].label}: ${CATALOG[res].actions[a]}`} checked={on} disabled={locked || pending} onChange={(e) => toggle(role, res, a, e.target.checked)} />
                              {CATALOG[res].actions[a]}
                              {HEAD_LOGIN_ONLY.has(`${res}:${a}`) && role.kind !== 'super' && <span className="rp-ho">Head office only</span>}
                            </label>
                          )
                        })}
                      </div>
                      {res === 'enquiry' && role.kind === 'staff' && has(role, 'enquiry:read') && <LeadSources key={role.key} role={role} sources={sources} locked={locked} notify={notify} />}
                      {help === res && (
                        <div className="rp-help">
                          <p>{PERM_HELP[res].about}</p>
                          <dl>{actions.map((a) => <div key={a}><dt>{CATALOG[res].actions[a]}</dt><dd>{PERM_HELP[res].actions[a]}</dd></div>)}</dl>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            ))}
          </div>
        )}
      </div>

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
          <label className="rp-nobranch">
            <input type="checkbox" checked={details.noBranch} onChange={(e) => setDetails({ ...details, noBranch: e.target.checked })} />
            <span><strong>Works without a branch</strong><small>For work that belongs to the whole institute, not one centre (e.g. Campus Connect). Someone holding only roles like this is added with no branch; give them a branch-based role too and a branch is needed. Branch pages (students, fees, leads) show nothing without a branch.</small></span>
          </label>
          {!details.key && <p className="section-hint" style={{ margin: '12px 0 0' }}>The role starts with no permissions except seeing courses. Tick what it may do after creating it.</p>}
          {editingRole && <p className="section-hint" style={{ margin: '12px 0 0' }}>{editingRole.users} user{editingRole.users === 1 ? '' : 's'} hold this role{editingRole.isSystem ? ' · built-in role' : ' · custom role'}.</p>}
          <Err msg={modalError} />
          <div className="modal-actions" style={{ justifyContent: 'space-between' }}>
            <div>{editingRole && !editingRole.isSystem && <DeleteButton label word="Delete role" what={`Role “${editingRole.name}”`} text={`The role “${editingRole.name}” is deleted for good. A role still given to someone cannot be deleted: take it off them first.`} done={`Role deleted: ${editingRole.name}`} run={() => deleteRoleAction(editingRole.key)} onDone={() => setDetails(null)} />}</div>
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

/**
 * Leads & enquiries → Which leads: every lead of the branch, or only leads from the sources picked (e.g. only Walk-in,
 * only Website). A lead given to the person or added by them is always theirs. Saved at once; the database enforces it.
 */
function LeadSources({ role, sources, locked, notify }: { role: RoleRow; sources: { id: string; value: string }[]; locked: boolean; notify: (m: string) => void }) {
  const [picked, setPicked] = useState<string[] | null>(role.leadSources)
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  const same = (a: string[] | null, b: string[] | null) => (a === null || b === null ? a === b : a.length === b.length && a.every((x) => b.includes(x)))
  const dirty = !same(picked, role.leadSources)
  const save = () => start(async () => {
    setErr('')
    const res = await setRoleLeadSourcesAction(role.key, picked)
    if (!res.ok) return setErr(res.error)
    notify(picked ? `${role.name} now sees only leads from: ${sources.filter((x) => picked.includes(x.id)).map((x) => x.value).join(', ')}` : `${role.name} now sees every lead`)
  })
  const flip = (id: string, on: boolean) => setPicked((p) => { const cur = p ?? []; return on ? [...cur, id] : cur.filter((x) => x !== id) })
  return (
    <div className="rp-help" style={{ marginTop: 8 }}>
      <p style={{ margin: '0 0 6px' }}><strong>Which leads this role sees</strong> — by where the lead came from. A lead given to the person or added by them is always shown.</p>
      <div className="rp-ticks">
        <label className={`rp-tick${picked === null ? ' on' : ''}`}><input type="radio" name={`ls-${role.key}`} checked={picked === null} disabled={locked || pending} onChange={() => setPicked(null)} /> All leads</label>
        <label className={`rp-tick${picked !== null ? ' on' : ''}`}><input type="radio" name={`ls-${role.key}`} checked={picked !== null} disabled={locked || pending} onChange={() => setPicked(role.leadSources ?? [])} /> Only these sources</label>
      </div>
      {picked !== null && (
        <div className="rp-ticks" style={{ marginTop: 6 }}>
          {sources.map((x) => (
            <label key={x.id} className={`rp-tick${picked.includes(x.id) ? ' on' : ''}`}>
              <input type="checkbox" checked={picked.includes(x.id)} disabled={locked || pending} onChange={(e) => flip(x.id, e.target.checked)} /> {x.value}
            </label>
          ))}
          {!sources.length && <small>No lead sources yet (Settings → Lookups).</small>}
        </div>
      )}
      {err && <p className="text-red" style={{ fontSize: 12, margin: '6px 0 0' }}>{err}</p>}
      {dirty && !locked && (
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <button type="button" className="button secondary small" disabled={pending} onClick={() => { setPicked(role.leadSources); setErr('') }}>Undo</button>
          <button type="button" className="button primary small" disabled={pending || (picked !== null && !picked.length)} onClick={save}>{pending ? 'Saving…' : 'Save which leads'}</button>
        </div>
      )}
    </div>
  )
}

/** "Set menu": the sidebar of everyone holding this role, arranged once by admin (fixed, or only where they start). */
function RoleMenuButton({ role, notify }: { role: RoleRow; notify: (m: string) => void }) {
  const [editing, setEditing] = useState<{ groups: NavGroup[]; hidden: ModuleKey[]; fixed: boolean; isSet: boolean } | null>(null)
  const [pending, start] = useTransition()
  const openMenu = () => start(async () => {
    const r = await getRoleNavAction(role.key)
    if (!r.ok) { notify(r.error); return }
    const nav = arrangeNav(modulesForRole(role), r.data.layout)
    setEditing({ ...nav, fixed: r.data.fixed, isSet: !!r.data.layout })
  })
  return <>
    <button type="button" className="button secondary" disabled={pending} title="Arrange the sidebar for everyone with this role" onClick={openMenu}><LayoutList size={14} /> {pending ? 'Opening…' : 'Set menu'}</button>
    {editing && <NavEditor groups={editing.groups} hidden={editing.hidden} iconOf={(k) => ICON[k]} forRole={{ key: role.key, name: role.name, fixed: editing.fixed, isSet: editing.isSet }}
      onClose={() => setEditing(null)} onSaved={(m) => { setEditing(null); notify(m) }} />}
  </>
}
