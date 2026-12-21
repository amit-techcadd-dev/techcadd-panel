'use client'
// "Customise menu": each person arranges their own sidebar. Drag a page (or use the arrows) to reorder it or move it to
// another group, hide what they do not use, rename, add, reorder or remove groups, or go back to the standard menu.
// Hidden pages still open from the search box and their links; what someone may open is never changed here.
import { useState, useTransition } from 'react'
import { ArrowDown, ArrowUp, Eye, EyeOff, GripVertical, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { saveNavLayoutAction, saveRoleNavAction } from '@/app/nav-actions'
import { Err, Modal } from '@/components/modal'
import { labelOf, type ModuleKey } from '@/lib/panel/modules'
import { MAX_GROUPS, type NavGroup } from '@/lib/panel/nav-layout'

type Drag = { g: number; i: number } | null

/** forRole: arranging a role's menu for everyone holding it (Roles & Permissions) instead of the person's own */
export function NavEditor({ groups: initial, hidden: initialHidden, iconOf, onClose, onSaved, forRole }: {
  groups: NavGroup[]; hidden: ModuleKey[]; iconOf: (k: ModuleKey) => React.ComponentType<{ size?: number }>
  onClose: () => void; onSaved: (m: string) => void
  forRole?: { key: string; name: string; fixed: boolean; isSet: boolean }
}) {
  const [fixed, setFixed] = useState(forRole?.fixed ?? true)
  const [groups, setGroups] = useState<NavGroup[]>(() => initial.map((g) => ({ ...g, items: [...g.items] })))
  const [hidden, setHidden] = useState<Set<ModuleKey>>(() => new Set(initialHidden))
  const [drag, setDrag] = useState<Drag>(null)
  const [over, setOver] = useState<string | null>(null)
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()

  /** Moves page (g, i) to group `tg` before position `ti` (the end when ti is past it). */
  const move = (g: number, i: number, tg: number, ti: number) => setGroups((cur) => {
    const next = cur.map((x) => ({ ...x, items: [...x.items] }))
    const [k] = next[g].items.splice(i, 1)
    if (g === tg && i < ti) ti--
    next[tg].items.splice(Math.max(0, Math.min(ti, next[tg].items.length)), 0, k)
    return next
  })
  const step = (g: number, i: number, d: -1 | 1) => {
    const items = groups[g].items
    if (i + d >= 0 && i + d < items.length) return move(g, i, g, d > 0 ? i + 2 : i - 1)
    // past the end of the group: into the next / previous group
    const tg = g + d
    if (tg < 0 || tg >= groups.length) return
    move(g, i, tg, d > 0 ? 0 : groups[tg].items.length)
  }
  const moveGroup = (g: number, d: -1 | 1) => setGroups((cur) => {
    const t = g + d
    if (t < 0 || t >= cur.length) return cur
    const next = [...cur];[next[g], next[t]] = [next[t], next[g]]
    return next
  })
  const toggle = (k: ModuleKey) => setHidden((h) => { const n = new Set(h); if (n.has(k)) n.delete(k); else n.add(k); return n })
  const drop = (tg: number, ti: number) => { if (drag) move(drag.g, drag.i, tg, ti); setDrag(null); setOver(null) }

  const save = (layout: Parameters<typeof saveNavLayoutAction>[0], msg: string) => start(async () => {
    setErr('')
    if (layout && layout.groups.some((g) => !g.title.trim())) return setErr('Every group needs a name')
    const r = forRole ? await saveRoleNavAction(forRole.key, layout, fixed) : await saveNavLayoutAction(layout)
    if (!r.ok) return setErr(r.error)
    onSaved(msg)
  })
  const shown = groups.reduce((n, g) => n + g.items.filter((k) => !hidden.has(k)).length, 0)

  return (
    <Modal title={forRole ? `Menu for ${forRole.name}` : 'Customise your menu'} onClose={onClose} wide>
      <p className="section-hint" style={{ marginTop: 0 }}>Drag a page (or use the arrows) to change its place or move it to another group. Hide what you do not use: it still opens from the search box. {forRole ? `This menu is for everyone with the ${forRole.name} role. It only arranges the menu: what they may open still comes from the role's ticks.` : 'Only your own menu changes.'}</p>
      {forRole && <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', margin: '0 0 10px', padding: 10, borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
        <input type="checkbox" checked={fixed} onChange={(e) => setFixed(e.target.checked)} style={{ marginTop: 3 }} />
        <span><strong>Fixed menu</strong><br /><small className="section-hint">Ticked: everyone with this role gets exactly this menu and cannot change it. Unticked: this is their starting menu, and each person may still customise their own.</small></span>
      </label>}
      <div className="nav-ed">
        {groups.map((g, gi) => (
          <div key={gi} className={`nav-ed-group${over === `g${gi}` ? ' over' : ''}`}
            onDragOver={(e) => { if (drag) { e.preventDefault(); setOver(`g${gi}`) } }} onDrop={(e) => { e.preventDefault(); drop(gi, g.items.length) }}>
            <div className="nav-ed-head">
              <input aria-label="Group name" value={g.title} maxLength={30} placeholder="Group name" onChange={(e) => setGroups((cur) => cur.map((x, j) => (j === gi ? { ...x, title: e.target.value } : x)))} />
              <button type="button" className="filter-button icon-only" title="Move the group up" aria-label={`Move ${g.title} up`} disabled={gi === 0} onClick={() => moveGroup(gi, -1)}><ArrowUp size={14} /></button>
              <button type="button" className="filter-button icon-only" title="Move the group down" aria-label={`Move ${g.title} down`} disabled={gi === groups.length - 1} onClick={() => moveGroup(gi, 1)}><ArrowDown size={14} /></button>
              <button type="button" className="filter-button icon-only" title={g.items.length ? 'Move its pages out first' : 'Remove the group'} aria-label={`Remove ${g.title}`} disabled={!!g.items.length} onClick={() => setGroups((cur) => cur.filter((_, j) => j !== gi))}><Trash2 size={14} /></button>
            </div>
            {g.items.map((k, i) => {
              const Icon = iconOf(k), off = hidden.has(k)
              return (
                <div key={k} className={`nav-ed-item${off ? ' off' : ''}${over === `${gi}:${i}` ? ' over' : ''}${drag?.g === gi && drag.i === i ? ' dragging' : ''}`} draggable
                  onDragStart={(e) => { setDrag({ g: gi, i }); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', k) }}
                  onDragEnd={() => { setDrag(null); setOver(null) }}
                  onDragOver={(e) => { if (drag) { e.preventDefault(); e.stopPropagation(); setOver(`${gi}:${i}`) } }}
                  onDrop={(e) => { e.preventDefault(); e.stopPropagation(); drop(gi, i) }}>
                  <GripVertical size={15} className="grip" aria-hidden />
                  <Icon size={16} />
                  <span>{labelOf(k)}</span>
                  {off && <small>Hidden</small>}
                  <button type="button" className="filter-button icon-only" title="Up" aria-label={`Move ${labelOf(k)} up`} disabled={gi === 0 && i === 0} onClick={() => step(gi, i, -1)}><ArrowUp size={13} /></button>
                  <button type="button" className="filter-button icon-only" title="Down" aria-label={`Move ${labelOf(k)} down`} disabled={gi === groups.length - 1 && i === g.items.length - 1} onClick={() => step(gi, i, 1)}><ArrowDown size={13} /></button>
                  {k === 'Dashboard'
                    ? <span className="filter-button icon-only" title="The dashboard always stays" style={{ opacity: .35 }}><Eye size={13} /></span>
                    : <button type="button" className="filter-button icon-only" title={off ? 'Show in my menu' : 'Hide from my menu'} aria-label={`${off ? 'Show' : 'Hide'} ${labelOf(k)}`} aria-pressed={off} onClick={() => toggle(k)}>{off ? <EyeOff size={13} /> : <Eye size={13} />}</button>}
                </div>
              )
            })}
            {!g.items.length && <p className="nav-ed-empty">Drag pages here</p>}
          </div>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
        <button type="button" className="filter-button" disabled={groups.length >= MAX_GROUPS} onClick={() => setGroups((cur) => [...cur, { title: 'My pages', items: [] }])}><Plus size={14} /> Add a group</button>
        <span className="section-hint" style={{ margin: 'auto 0' }}>{shown} page{shown === 1 ? '' : 's'} shown · {hidden.size} hidden</span>
      </div>
      <Err msg={err} />
      <div className="modal-actions">
        {(!forRole || forRole.isSet) && <button type="button" className="button secondary" disabled={pending} onClick={() => save(null, forRole ? `${forRole.name}: menu removed, back to the standard one` : 'Menu back to the standard one')} title="Standard groups and order, nothing hidden"><RotateCcw size={14} /> {forRole ? 'Remove role menu' : 'Standard menu'}</button>}
        <span style={{ flex: 1 }} />
        <button type="button" className="button secondary" onClick={onClose}>Cancel</button>
        <button type="button" className="button primary" disabled={pending} onClick={() => save({ groups: groups.map((g) => ({ title: g.title.trim(), items: g.items })), hidden: [...hidden] }, forRole ? `Menu saved for everyone with the ${forRole.name} role${fixed ? ' (fixed)' : ''}` : 'Your menu is saved')}>{pending ? 'Saving…' : forRole ? `Save for ${forRole.name}` : 'Save my menu'}</button>
      </div>
    </Modal>
  )
}
