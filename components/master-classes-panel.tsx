'use client'
// Master Classes: special classes (title, instructor, date and time, link or venue) for the students a filter picks:
// branches (locations), courses (technologies) and trainers, each one, several or all. Students see them in their
// portal and press "I'm interested"; "Send WhatsApp" invites every picked student who has not booked yet.
import { useEffect, useMemo, useState, useTransition } from 'react'
import { CalendarClock, Check, Lock, LockOpen, MapPin, Pencil, Plus, Presentation, Search, Send, Users, Video, X } from 'lucide-react'
import {
  masterClassSeatsAction, previewMasterClassAction, removeMasterClassAction, saveMasterClassAction, sendMasterClassWhatsAppAction, setMasterClassOpenAction,
} from '@/app/master-class-actions'
import { DeleteButton } from '@/components/delete-button'
import { Err, Modal } from '@/components/modal'
import { useNavRouter } from '@/components/nav-progress'
import { useNotify } from '@/components/panel-shell'
import type { MasterClass, McMode, McOptions, McSeat, McStatus } from '@/modules/masterclasses/service'

const MODES: Record<McMode, string> = { online: 'Online', offline: 'At the branch', hybrid: 'Online and at the branch' }
const STATUSES: Record<McStatus, string> = { active: 'Active', on_hold: 'On hold', completed: 'Course completed' }
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })
const istDate = (iso: string) => new Date(new Date(iso).getTime() + 5.5 * 3600_000).toISOString()
const ended = (m: MasterClass) => new Date(m.startsAt).getTime() + m.durationMin * 60_000 < Date.now()
type Branch = { id: string; code: string; name: string }
type Can = { create: boolean; update: boolean; remove: boolean; whatsapp: boolean }

export function MasterClassesPanel({ rows, options, branches, isSuper, can }: { rows: MasterClass[]; options: McOptions; branches: Branch[]; isSuper: boolean; can: Can }) {
  const router = useNavRouter()
  const notify = useNotify()
  const [tab, setTab] = useState<'coming' | 'past'>('coming')
  const [editing, setEditing] = useState<MasterClass | 'new' | null>(null)
  const [seatsOf, setSeatsOf] = useState<MasterClass | null>(null)
  const [sending, setSending] = useState<MasterClass | null>(null)
  const [pending, start] = useTransition()
  const coming = rows.filter((m) => !ended(m)), past = rows.filter(ended)
  const list = tab === 'coming' ? coming : past
  const toggleOpen = (m: MasterClass) => start(async () => {
    const r = await setMasterClassOpenAction(m.id, !m.isOpen)
    notify(r.ok ? (m.isOpen ? 'Booking closed' : 'Booking open again') : r.error); router.refresh()
  })
  return (
    <section className="page-container table-page">
      <div className="page-heading">
        <div><p className="eyebrow">Teaching / Master Classes</p><h1>Master Classes</h1>
          <p className="subheading">Special classes for the students you pick: by branch, by course (technology) and by trainer, one, several or all. They see it in their student portal and press “I’m interested” to book a seat; send them the invitation on WhatsApp.{isSuper ? '' : ' A branch makes them for its own students.'}</p></div>
        <div className="heading-actions">{can.create && <button className="button primary" onClick={() => setEditing('new')}><Plus size={17} /> New master class</button>}</div>
      </div>
      <div className="cd-tabs" role="tablist" style={{ marginBottom: 12 }}>
        <button type="button" role="tab" aria-selected={tab === 'coming'} className={tab === 'coming' ? 'on' : ''} onClick={() => setTab('coming')}><CalendarClock size={14} /> Coming up {coming.length ? `(${coming.length})` : ''}</button>
        <button type="button" role="tab" aria-selected={tab === 'past'} className={tab === 'past' ? 'on' : ''} onClick={() => setTab('past')}><Check size={14} /> Over {past.length ? `(${past.length})` : ''}</button>
      </div>
      <div className="an-list">
        {list.map((m) => {
          const over = ended(m)
          return (
            <article key={m.id} className={`panel an-card mc-card${over ? ' ended' : ''}`}>
              <div className="an-head">
                <div>
                  <h2><Presentation size={16} /> {m.title} {!m.isOpen && !over && <span className="status-badge status-red"><span className="status-dot" />Booking closed</span>}</h2>
                  <small>By <b>{m.instructor}</b> · {when(m.startsAt)} · {m.durationMin} min · {m.mode === 'offline' ? <><MapPin size={11} /> {m.venue}</> : m.mode === 'hybrid' ? <><MapPin size={11} /> {m.venue} + <Video size={11} /> online</> : <><Video size={11} /> Online</>}</small>
                  <small>Made by {m.maker}{m.madeBy ? ` (${m.madeBy})` : ''}</small>
                </div>
                <div className="row-actions">
                  <button type="button" className="filter-button" onClick={() => setSeatsOf(m)}><Users size={14} /> {m.booked} booked{m.seats ? ` / ${m.seats}` : ''}</button>
                  {m.mine && can.whatsapp && !over && <button type="button" className="filter-button" disabled={pending} onClick={() => setSending(m)}><Send size={14} /> Send WhatsApp</button>}
                  {m.mine && can.update && !over && <button type="button" className="filter-button icon-only" disabled={pending} title={m.isOpen ? 'Close booking' : 'Open booking'} aria-label={m.isOpen ? 'Close booking' : 'Open booking'} onClick={() => toggleOpen(m)}>{m.isOpen ? <Lock size={14} /> : <LockOpen size={14} />}</button>}
                  {m.mine && can.update && <button type="button" className="filter-button icon-only" title="Edit" aria-label="Edit" onClick={() => setEditing(m)}><Pencil size={14} /></button>}
                  {m.mine && can.remove && <DeleteButton what={`Master class “${m.title}”`} run={() => removeMasterClassAction(m.id)} onDone={() => router.refresh()} />}
                </div>
              </div>
              {m.about && <p className="an-body">{m.about}</p>}
              <div className="mc-for">
                <span><b>Students:</b> {m.audience.toLocaleString('en-IN')}</span>
                <span><b>Branches:</b> {m.branchNames.length ? m.branchNames.join(', ') : 'All'}</span>
                <span><b>Courses:</b> {m.courseNames.length ? m.courseNames.join(', ') : 'All'}</span>
                <span><b>Trainers:</b> {m.trainerNames.length ? m.trainerNames.join(', ') : 'All'}</span>
                <span><b>Status:</b> {m.statuses.map((s) => STATUSES[s] ?? s).join(', ')}</span>
                {m.link && <span><b>Link:</b> <a href={m.link} target="_blank" rel="noreferrer">{m.link}</a></span>}
                <span><b>WhatsApp:</b> {m.sentAt ? `${m.sentCount.toLocaleString('en-IN')} sent, last ${when(m.sentAt)}` : 'not sent yet'}</span>
              </div>
            </article>
          )
        })}
        {!list.length && <div className="panel hd-empty"><Presentation size={34} /><p>{tab === 'coming' ? `No master class coming up.${can.create ? ' Make one and pick its students.' : ''}` : 'No master class is over yet.'}</p></div>}
      </div>
      {editing && <McForm row={editing === 'new' ? null : editing} options={options} branches={branches} isSuper={isSuper} onClose={() => setEditing(null)}
        onDone={(msg) => { setEditing(null); notify(msg); router.refresh() }} />}
      {seatsOf && <SeatsList m={seatsOf} onClose={() => setSeatsOf(null)} />}
      {sending && <SendWhatsApp m={sending} onClose={() => setSending(null)} onDone={(msg) => { setSending(null); notify(msg); router.refresh() }} />}
    </section>
  )
}

/** A list to tick from, with a search; nothing ticked = all. */
function MultiPick({ label, items, value, onChange, allWord }: {
  label: string; items: { id: string; name: string; hint?: string; group?: string }[]; value: string[]; onChange: (v: string[]) => void; allWord: string
}) {
  const [q, setQ] = useState('')
  const shown = useMemo(() => { const t = q.trim().toLowerCase(); return t ? items.filter((i) => `${i.name} ${i.hint ?? ''} ${i.group ?? ''}`.toLowerCase().includes(t)) : items }, [items, q])
  const set = new Set(value)
  const flip = (id: string) => onChange(set.has(id) ? value.filter((x) => x !== id) : [...value, id])
  const groups = [...new Set(shown.map((i) => i.group ?? ''))]
  const name = new Map(items.map((i) => [i.id, i.name]))
  return (
    <div className="mc-pick">
      <div className="mc-pick-head"><b>{label}</b><span>{value.length ? `${value.length} picked` : allWord}</span>{value.length > 0 && <button type="button" className="link-button" onClick={() => onChange([])}>Clear (all)</button>}</div>
      {value.length > 0 && <div className="chip-list">{value.map((id) => <span key={id} className="chip">{name.get(id) ?? '…'}<button type="button" aria-label="Remove" onClick={() => flip(id)}><X size={11} /></button></span>)}</div>}
      <label className="mc-search"><Search size={13} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${label.toLowerCase()}`} /></label>
      <div className="mc-pick-list">
        {groups.map((g) => {
          const inG = shown.filter((i) => (i.group ?? '') === g)
          const allOn = inG.every((i) => set.has(i.id))
          return (
            <div key={g || '-'}>
              {g && <label className="mc-pick-group"><input type="checkbox" checked={allOn} onChange={() => onChange(allOn ? value.filter((x) => !inG.some((i) => i.id === x)) : [...new Set([...value, ...inG.map((i) => i.id)])])} /> {g} <small>(all {inG.length})</small></label>}
              {inG.map((i) => <label key={i.id} className={g ? 'in-group' : ''}><input type="checkbox" checked={set.has(i.id)} onChange={() => flip(i.id)} /> {i.name}{i.hint && <small> · {i.hint}</small>}</label>)}
            </div>
          )
        })}
        {!shown.length && <small style={{ padding: 6 }}>Nothing matches.</small>}
      </div>
    </div>
  )
}

function McForm({ row, options, branches, isSuper, onClose, onDone }: { row: MasterClass | null; options: McOptions; branches: Branch[]; isSuper: boolean; onClose: () => void; onDone: (msg: string) => void }) {
  const at = row ? istDate(row.startsAt) : null
  const [f, setF] = useState({
    title: row?.title ?? '', instructor: row?.instructor ?? '', about: row?.about ?? '', date: at?.slice(0, 10) ?? '', time: at?.slice(11, 16) ?? '',
    durationMin: String(row?.durationMin ?? 60), mode: (row?.mode ?? 'online') as McMode, venue: row?.venue ?? '', link: row?.link ?? '', seats: row?.seats ? String(row.seats) : '',
  })
  const [branchIds, setBranchIds] = useState<string[]>(row?.branchIds ?? [])
  const [courseIds, setCourseIds] = useState<string[]>(row?.courseIds ?? [])
  const [trainerIds, setTrainerIds] = useState<string[]>(row?.trainerIds ?? [])
  const [statuses, setStatuses] = useState<McStatus[]>(row?.statuses ?? ['active', 'on_hold'])
  const [count, setCount] = useState<{ total: number; sample: string[] } | null>(null)
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  // branches picked: only the courses with students there and the trainers who teach there (none picked: all)
  const inBranches = (ids: string[]) => !branchIds.length || ids.some((b) => branchIds.includes(b))
  const courseList = options.courses.filter((c) => inBranches(c.branchIds) || courseIds.includes(c.id))
  const trainerList = options.trainers.filter((t) => inBranches(t.branchIds) || trainerIds.includes(t.id))
  const pickBranches = (next: string[]) => {
    setBranchIds(next)
    const keep = (ids: string[]) => !next.length || ids.some((b) => next.includes(b))
    setCourseIds((v) => v.filter((id) => keep(options.courses.find((c) => c.id === id)?.branchIds ?? [])))
    setTrainerIds((v) => v.filter((id) => keep(options.trainers.find((t) => t.id === id)?.branchIds ?? [])))
  }
  const put = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value })
  // how many students the filter picks, as it changes
  const key = JSON.stringify([branchIds, courseIds, trainerIds, statuses])
  useEffect(() => {
    if (!statuses.length) { setCount(null); return }
    let live = true
    const t = setTimeout(async () => { const r = await previewMasterClassAction({ branchIds, courseIds, trainerIds, statuses }); if (live && r.ok && r.data) setCount(r.data) }, 350)
    return () => { live = false; clearTimeout(t) }
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  function submit(e: React.FormEvent) {
    e.preventDefault()
    start(async () => {
      const r = await saveMasterClassAction(row?.id ?? null, {
        ...f, about: f.about || null, venue: f.venue || null, link: f.link || null, seats: f.seats ? Number(f.seats) : null, durationMin: Number(f.durationMin),
        branchIds, courseIds, trainerIds, statuses,
      })
      if (!r.ok) return setError(r.error)
      onDone(row ? 'Master class saved' : 'Master class made: it shows in the portal of the students it is for')
    })
  }
  return (
    <Modal title={row ? 'Edit master class' : 'New master class'} onClose={onClose} wide>
      <form onSubmit={submit}>
        <div className="form-grid">
          <label>Title<span className="required-mark">*</span><input value={f.title} onChange={put('title')} required maxLength={150} placeholder="e.g. Revit for real projects" /></label>
          <label>Instructor<span className="required-mark">*</span><input value={f.instructor} onChange={put('instructor')} required maxLength={120} placeholder="Who takes the class" /></label>
          <label>Date<span className="required-mark">*</span><input type="date" value={f.date} onChange={put('date')} required /></label>
          <label>Time<span className="required-mark">*</span><input type="time" value={f.time} onChange={put('time')} required /></label>
          <label>Length (minutes)<input type="number" min={5} max={1440} value={f.durationMin} onChange={put('durationMin')} /></label>
          <label>Seats (optional)<input type="number" min={1} value={f.seats} onChange={put('seats')} placeholder="No limit" /></label>
          <label>Where<select value={f.mode} onChange={put('mode')}>{(Object.keys(MODES) as McMode[]).map((k) => <option key={k} value={k}>{MODES[k]}</option>)}</select></label>
          {f.mode !== 'offline' && <label>Online link<input value={f.link} onChange={put('link')} maxLength={500} placeholder="https://meet.google.com/…" /><small className="reg-note">Students see it once they book a seat.</small></label>}
          {f.mode !== 'online' && <label>Venue<span className="required-mark">*</span><input value={f.venue} onChange={put('venue')} maxLength={300} placeholder="e.g. Mohali branch, Seminar hall" /></label>}
          <label className="full-label">About the class<textarea rows={3} value={f.about} onChange={put('about')} maxLength={3000} placeholder="What students will learn, what to bring…" /></label>
        </div>
        <h3 className="mc-sub">Which students</h3>
        <p className="reg-note" style={{ marginTop: 0 }}>A student is picked when one of their courses matches every part below. Nothing ticked in a part = all. Tick branches first: the courses and trainers then show only those of the branches picked.</p>
        <div className="mc-picks">
          {isSuper
            ? <MultiPick label="Branches" allWord="All branches" items={branches.map((b) => ({ id: b.id, name: b.name, hint: b.code }))} value={branchIds} onChange={pickBranches} />
            : <div className="mc-pick"><div className="mc-pick-head"><b>Branches</b><span>Your branch</span></div><small>A branch makes master classes for its own students.</small></div>}
          <MultiPick label="Courses" allWord="All courses" items={courseList.map((c) => ({ id: c.id, name: c.title, group: c.department }))} value={courseIds} onChange={setCourseIds} />
          <MultiPick label="Trainers" allWord="All trainers" items={trainerList.map((t) => ({ id: t.id, name: t.name, hint: t.branches }))} value={trainerIds} onChange={setTrainerIds} />
        </div>
        <div className="mc-status">
          <b>Student status</b>
          {(Object.keys(STATUSES) as McStatus[]).map((s) => <label key={s}><input type="checkbox" checked={statuses.includes(s)} onChange={() => setStatuses(statuses.includes(s) ? statuses.filter((x) => x !== s) : [...statuses, s])} /> {STATUSES[s]}</label>)}
        </div>
        <p className="mc-count"><Users size={15} /> {count ? <><b>{count.total.toLocaleString('en-IN')}</b> student{count.total === 1 ? '' : 's'} picked{count.sample.length ? `: ${count.sample.join(', ')}${count.total > count.sample.length ? '…' : ''}` : ''}</> : statuses.length ? 'Counting…' : 'Pick a student status'}</p>
        <Err msg={error} />
        <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={pending}>{pending ? 'Saving…' : row ? 'Save' : 'Make master class'}</button></div>
      </form>
    </Modal>
  )
}

function SeatsList({ m, onClose }: { m: MasterClass; onClose: () => void }) {
  const [rows, setRows] = useState<McSeat[] | null>(null)
  const [error, setError] = useState('')
  useEffect(() => { masterClassSeatsAction(m.id).then((r) => (r.ok ? setRows(r.data ?? []) : setError(r.error))) }, [m.id])
  const phones = rows?.some((r) => r.phone)
  return (
    <Modal title={`Booked: ${m.title}`} onClose={onClose} wide>
      <Err msg={error} />
      {!rows ? !error && <p className="section-hint">Loading…</p> : !rows.length ? <p className="section-hint">Nobody has booked a seat yet.</p> : (
        <div className="table-scroll"><table>
          <thead><tr><th>#</th><th>Student</th><th>Reg no</th><th>Branch</th><th>Course</th>{phones && <th>Phone</th>}<th>Booked</th></tr></thead>
          <tbody>{rows.map((r, i) => <tr key={r.regNo + i}><td>{i + 1}</td><td><strong>{r.name}</strong></td><td>{r.regNo}</td><td>{r.branch}</td><td>{r.course ?? '—'}</td>{phones && <td>{r.phone ?? '—'}</td>}<td>{when(r.at)}</td></tr>)}</tbody>
        </table></div>
      )}
      <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Close</button></div>
    </Modal>
  )
}

function SendWhatsApp({ m, onClose, onDone }: { m: MasterClass; onClose: () => void; onDone: (msg: string) => void }) {
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  const send = () => start(async () => {
    const r = await sendMasterClassWhatsAppAction(m.id)
    if (!r.ok || !r.data) return setError(r.ok ? 'Could not send' : r.error)
    const { queued, already, off } = r.data
    onDone(`${queued.toLocaleString('en-IN')} WhatsApp invitation${queued === 1 ? '' : 's'} on the way${already ? ` (${already} already had it)` : ''}${off ? ` · ${off} not sent: WhatsApp off for their branch` : ''}`)
  })
  return (
    <Modal title="Send WhatsApp invitation" onClose={onClose}>
      <p>The “Master class invitation” goes on WhatsApp (AiSensy) to the <b>{m.audience.toLocaleString('en-IN')}</b> student{m.audience === 1 ? '' : 's'} “{m.title}” is for, except those who already booked a seat. Each mobile number gets it once per class: sending again only reaches students added since.</p>
      <p className="reg-note">It needs the AiSensy API campaign <code>techcadd_master_class</code> (Settings → WhatsApp &amp; SMS shows the template wording to get approved).</p>
      <Err msg={error} />
      <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button type="button" className="button primary" disabled={pending} onClick={send}><Send size={15} /> {pending ? 'Sending…' : 'Send now'}</button></div>
    </Modal>
  )
}
