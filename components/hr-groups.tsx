'use client'
// Teams (HR): "All members" and the branch's groups with their lead and members; making and changing groups needs
// "Team groups". Also My HR's "My teams" card (who of my teams is off).
import { useMemo, useState, useTransition } from 'react'
import { CalendarOff, Crown, Pencil, Plus, Trash2, UsersRound } from 'lucide-react'
import { deleteGroupAction, saveGroupAction } from '@/app/hr-group-actions'
import { Err, Modal } from '@/components/modal'
import { useNavRouter } from '@/components/nav-progress'
import { useNotify } from '@/components/panel-shell'
import type { Group, MyTeam } from '@/modules/hr/groups'

const day = (d: string) => new Date(`${d.slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }) + (d.includes('½') ? ' ½' : '')

export function HrGroupsPanel({ groups, canEdit }: { groups: Group[]; canEdit: boolean }) {
  const router = useNavRouter()
  const notify = useNotify()
  const [editing, setEditing] = useState<Group | 'new' | null>(null)
  const [busy, start] = useTransition()
  const all = groups[0]
  const remove = (g: Group) => start(async () => {
    const r = await deleteGroupAction(g.id)
    if (!r.ok) return notify(r.error)
    notify(`${g.name} deleted`); router.refresh()
  })
  return (
    <section className="page-container col-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">HR / Teams</p>
          <h1>Teams</h1>
          <p className="subheading">Groups of the branch’s people with a lead. Weekly Reports and Leaves can be filtered by group, and every employee sees their teams in My HR with who is off — so a leave never surprises the team.</p>
        </div>
        {canEdit && <div className="row-actions"><button type="button" className="button primary" onClick={() => setEditing('new')}><Plus size={16} /> New group</button></div>}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 14 }}>
        {groups.map((g) => (
          <div key={g.id} className="panel" style={{ padding: 16, display: 'grid', gap: 8, alignContent: 'start', border: g.builtIn ? '1px solid rgba(74,74,244,0.35)' : undefined }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'start' }}>
              <div><h2 style={{ margin: 0, fontSize: 16, display: 'flex', gap: 6, alignItems: 'center' }}><UsersRound size={16} /> {g.name}</h2>
                <small className="section-hint">{g.members.length} member{g.members.length === 1 ? '' : 's'}{g.builtIn ? ' · built in' : ''}</small></div>
              {canEdit && !g.builtIn && <div className="row-actions">
                <button type="button" className="filter-button icon-only" aria-label={`Edit ${g.name}`} onClick={() => setEditing(g)}><Pencil size={14} /></button>
                <button type="button" className="filter-button icon-only" aria-label={`Delete ${g.name}`} disabled={busy} onClick={() => remove(g)}><Trash2 size={14} /></button>
              </div>}
            </div>
            {g.description && <p className="section-hint" style={{ margin: 0, whiteSpace: 'normal' }}>{g.description}</p>}
            {g.leadName && <span style={{ fontSize: 13 }}><Crown size={13} color="#f59e0b" /> Lead: <strong>{g.leadName}</strong></span>}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
              {g.members.slice(0, 24).map((m) => <span key={m.userId} title={[m.empCode, m.designation].filter(Boolean).join(' · ')} style={{ fontSize: 12, padding: '2px 8px', borderRadius: 99, background: m.userId === g.leadId ? 'rgba(245,158,11,0.15)' : 'rgba(148,163,184,0.15)' }}>{m.name}</span>)}
              {g.members.length > 24 && <small className="section-hint">+{g.members.length - 24} more</small>}
              {!g.members.length && <small className="section-hint">Nobody yet.</small>}
            </div>
          </div>
        ))}
      </div>
      {editing && <GroupForm group={editing === 'new' ? null : editing} people={all.members} onClose={() => setEditing(null)} onSaved={(n) => { setEditing(null); notify(`${n} saved`); router.refresh() }} />}
    </section>
  )
}

function GroupForm({ group, people, onClose, onSaved }: { group: Group | null; people: Group['members']; onClose: () => void; onSaved: (name: string) => void }) {
  const [name, setName] = useState(group?.name ?? '')
  const [description, setDescription] = useState(group?.description ?? '')
  const [leadId, setLeadId] = useState(group?.leadId ?? '')
  const [members, setMembers] = useState<string[]>(group?.members.map((m) => m.userId) ?? [])
  const [q, setQ] = useState('')
  const [err, setErr] = useState('')
  const [busy, start] = useTransition()
  const shown = useMemo(() => people.filter((p) => !q || `${p.name} ${p.empCode} ${p.designation ?? ''} ${p.department ?? ''}`.toLowerCase().includes(q.toLowerCase())), [people, q])
  const save = () => start(async () => {
    setErr('')
    const r = await saveGroupAction({ id: group?.id ?? null, name, description, leadId, members })
    if (!r.ok) return setErr(r.error)
    onSaved(name)
  })
  return (
    <Modal title={group ? `Edit ${group.name}` : 'New group'} onClose={onClose} wide>
      <form onSubmit={(e) => { e.preventDefault(); save() }}>
        <div className="wl-form">
          <label>Name<span className="required-mark">*</span><input required minLength={2} maxLength={60} value={name} placeholder="e.g. Counselling team" onChange={(e) => setName(e.target.value)} /></label>
          <label>Lead<select value={leadId} onChange={(e) => { setLeadId(e.target.value); if (e.target.value && !members.includes(e.target.value)) setMembers([...members, e.target.value]) }}>
            <option value="">No lead</option>{people.map((p) => <option key={p.userId} value={p.userId}>{p.name} ({p.empCode})</option>)}</select></label>
          <label className="wide">What the group is for<input maxLength={300} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', margin: '10px 0 6px' }}>
          <strong style={{ fontSize: 13 }}>Members · {members.length}</strong>
          <input style={{ flex: 1 }} placeholder="Search name, code, designation" value={q} onChange={(e) => setQ(e.target.value)} />
          <button type="button" className="filter-button" onClick={() => setMembers([...new Set([...members, ...shown.map((p) => p.userId)])])}>Tick all shown</button>
        </div>
        <div style={{ maxHeight: 300, overflow: 'auto', display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 4, border: '1px solid rgba(148,163,184,0.3)', borderRadius: 8, padding: 8 }}>
          {shown.map((p) => (
            <label key={p.userId} className="checkbox-row" style={{ fontSize: 13 }}><input type="checkbox" checked={members.includes(p.userId)} disabled={p.userId === leadId}
              onChange={(e) => setMembers((m) => (e.target.checked ? [...m, p.userId] : m.filter((x) => x !== p.userId)))} /> {p.name}<small className="section-hint"> {p.designation ?? p.empCode}</small></label>
          ))}
        </div>
        <Err msg={err} />
        <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Save group'}</button></div>
      </form>
    </Modal>
  )
}

/** My HR: my teams and who of them is off today / this week (names and days only). */
export function MyTeamsCard({ teams }: { teams: MyTeam[] }) {
  if (!teams.length) return null
  return (
    <div className="panel" style={{ padding: 16 }}>
      <div className="panel-header" style={{ padding: 0, marginBottom: 10 }}><div><h2 style={{ display: 'flex', gap: 8, alignItems: 'center' }}><UsersRound size={17} /> My teams</h2><span>Who of your teams is on leave, so the work can be planned around it.</span></div></div>
      <div style={{ display: 'grid', gap: 10 }}>
        {teams.map((t) => (
          <div key={t.id} style={{ border: '1px solid rgba(148,163,184,0.3)', borderRadius: 10, padding: 10, fontSize: 13, display: 'grid', gap: 4 }}>
            <div><strong>{t.name}</strong> <small className="section-hint">{t.size} people{t.leadName ? ` · lead ${t.leadName}` : ''}</small></div>
            {t.members.length > 0 && <small className="section-hint" style={{ whiteSpace: 'normal' }}>{t.members.join(', ')}</small>}
            <span className={t.offToday.length ? 'text-amber' : 'text-green'}><CalendarOff size={13} /> Off today: {t.offToday.length ? t.offToday.join(', ') : 'nobody'}</span>
            {t.offThisWeek.length > 0 && <small style={{ color: '#64748b' }}>This week: {t.offThisWeek.map((o) => `${o.name} (${o.days.map(day).join(', ')})`).join(' · ')}</small>}
          </div>
        ))}
      </div>
    </div>
  )
}

/** A group picker for the filters (Weekly Reports, Leaves). */
export function GroupFilter({ groups, value, onChange }: { groups: { id: string; name: string }[]; value: string; onChange: (id: string) => void }) {
  if (groups.length <= 1) return null
  return (
    <label className="filter-button" style={{ gap: 6 }}>Group
      <select value={value || 'all'} onChange={(e) => onChange(e.target.value === 'all' ? '' : e.target.value)} style={{ border: 0, background: 'transparent' }}>
        {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
      </select>
    </label>
  )
}
