'use client'
// Tasks: given to me, given by me, all of the branch, and the task chart (who may give tasks to whom). The giver picks
// only from the people the chart (or "Give tasks to anyone") allows; the receiver moves the task on; both comment.
import { useEffect, useMemo, useState, useTransition } from 'react'
import { usePathname } from 'next/navigation'
import { CheckCircle2, CircleDot, MessageSquare, Pencil, Plus, RotateCcw, Save, XCircle } from 'lucide-react'
import {
  addTaskCommentAction, createTaskAction, saveTaskChartAction, setTaskStatusAction, taskCommentsAction, updateTaskAction,
} from '@/app/hr-task-actions'
import { DateInput } from '@/components/date-input'
import { Err, Modal } from '@/components/modal'
import { useNavRouter } from '@/components/nav-progress'
import { useNotify } from '@/components/panel-shell'
import type { Person, TaskChart, TaskComment, TaskPriority, TaskRow, TaskStatus } from '@/modules/hr/tasks'

type Can = { all: boolean; chart: boolean; anyone: boolean }
const STATUS_LABEL: Record<TaskStatus, string> = { open: 'Open', in_progress: 'In progress', done: 'Done', cancelled: 'Cancelled' }
const STATUS_CLASS: Record<TaskStatus, string> = { open: 'text-amber', in_progress: 'text-blue', done: 'text-green', cancelled: '' }
const PRIORITY_LABEL: Record<TaskPriority, string> = { low: 'Low', normal: 'Normal', high: 'High', urgent: 'Urgent' }
const fmt = (k: string) => new Date(`${k}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })

export function TasksPanel({ tab, show, me, today, tasks, receivers, chart, chartError, can, manager }: {
  manager?: boolean
  tab: string; show: string; me: string; today: string; tasks: TaskRow[]; receivers: Person[]
  chart: TaskChart | null; chartError: string; can: Can
}) {
  const router = useNavRouter()
  const path = usePathname()
  const notify = useNotify()
  const go = (patch: Partial<{ tab: string; show: string }>) => {
    const v = { tab, show, ...patch }
    router.push(`${path}?${new URLSearchParams(Object.entries(v).filter(([k, x]) => x && !(k === 'tab' && x === 'mine') && !(k === 'show' && x === 'active')))}`)
  }
  const [creating, setCreating] = useState(false)
  const [open, setOpen] = useState<TaskRow | null>(null)
  // filters (on the list shown): words, the other person, priority, overdue only, due between
  const [fq, setFq] = useState('')
  const [fwho, setFwho] = useState('')
  const [fpri, setFpri] = useState('')
  const [flate, setFlate] = useState(false)
  const [ffrom, setFfrom] = useState('')
  const [fto, setFto] = useState('')
  const whoOf = (t: TaskRow) => (tab === 'mine' ? t.assignedByName : t.assignedToName)
  const others = useMemo(() => [...new Set(tasks.map(whoOf).filter(Boolean))].sort(), [tasks, tab]) // eslint-disable-line react-hooks/exhaustive-deps
  const list = tasks.filter((t) => (!fq || `${t.title} ${t.details ?? ''}`.toLowerCase().includes(fq.toLowerCase()))
    && (!fwho || whoOf(t) === fwho || (tab === 'all' && (t.assignedByName === fwho || t.assignedToName === fwho)))
    && (!fpri || t.priority === fpri) && (!flate || t.overdue)
    && (!ffrom || (t.dueOn ?? '') >= ffrom) && (!fto || (!!t.dueOn && t.dueOn <= fto)))
  const filtered = !!(fq || fwho || fpri || flate || ffrom || fto)
  const overdue = tasks.filter((t) => t.overdue).length
  const tabs: [string, string][] = [['mine', 'Given to me'], ['given', 'Given by me'], ...(can.all ? [['all', 'All of the branch'] as [string, string]] : []), ...(can.chart ? [['chart', 'Task chart'] as [string, string]] : [])]

  return (
    <section className="page-container table-page col-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">HR / Tasks</p>
          <h1>Tasks</h1>
          <p className="subheading">Tasks given to you and by you. {manager ? `You are a manager: you can give tasks to everyone of your branch (${receivers.length} ${receivers.length === 1 ? 'person' : 'people'}) with “Give a task”.` : receivers.length ? `You may give tasks to ${receivers.length} ${receivers.length === 1 ? 'person' : 'people'} with “Give a task”.` : 'Nobody is ticked for you on the task chart yet, so you cannot give tasks (HR can mark you as a manager, or tick people for you on the task chart).'}</p>
        </div>
        <div className="row-actions">
          {receivers.length > 0 && <button type="button" className="button primary" onClick={() => setCreating(true)}><Plus size={16} /> Give a task</button>}
        </div>
      </div>

      <div className="cd-tabs" role="tablist">
        {tabs.map(([k, label]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => go({ tab: k })}>{label}{tab === k && k !== 'chart' && <b>{tasks.length}</b>}</button>)}
      </div>

      {tab === 'chart' ? (chart ? <ChartEditor chart={chart} onSaved={(m) => { notify(m); router.refresh() }} /> : <div className="panel" style={{ padding: 20 }}>{chartError || 'The task chart could not be opened.'}</div>) : (
        <div className="panel table-panel">
          <div className="panel-header">
            <div><h2>{tabs.find(([k]) => k === tab)?.[1]}</h2><span>{overdue ? <span className="text-red">{overdue} overdue · </span> : null}Open and in-progress first, urgent first.</span></div>
            <div className="col-presets" role="group" aria-label="Show">
              {([['active', 'Open'], ['closed', 'Done & cancelled'], ['all', 'All']] as const).map(([k, label]) => <button key={k} type="button" className={show === k ? 'on' : ''} onClick={() => go({ show: k })}>{label}</button>)}
            </div>
          </div>
          <div className="table-toolbar" style={{ gap: 8, flexWrap: 'wrap' }}>
            <input placeholder="Search tasks" value={fq} onChange={(e) => setFq(e.target.value)} style={{ minWidth: 200 }} />
            <select value={fwho} onChange={(e) => setFwho(e.target.value)} aria-label="Person"><option value="">{tab === 'mine' ? 'Given by anyone' : tab === 'given' ? 'Given to anyone' : 'Anyone'}</option>{others.map((n) => <option key={n}>{n}</option>)}</select>
            <select value={fpri} onChange={(e) => setFpri(e.target.value)} aria-label="Priority"><option value="">Any priority</option>{(Object.keys(PRIORITY_LABEL) as TaskPriority[]).map((k) => <option key={k} value={k}>{PRIORITY_LABEL[k]}</option>)}</select>
            <label className="filter-button" style={{ gap: 6 }}><input type="checkbox" checked={flate} onChange={(e) => setFlate(e.target.checked)} /> Overdue only</label>
            <label className="filter-button" style={{ gap: 6 }}>Due from<input type="date" value={ffrom} onChange={(e) => setFfrom(e.target.value)} style={{ border: 0, background: 'transparent' }} /></label>
            <label className="filter-button" style={{ gap: 6 }}>to<input type="date" value={fto} onChange={(e) => setFto(e.target.value)} style={{ border: 0, background: 'transparent' }} /></label>
            {filtered && <button type="button" className="filter-button" onClick={() => { setFq(''); setFwho(''); setFpri(''); setFlate(false); setFfrom(''); setFto('') }}>Clear · {list.length} of {tasks.length}</button>}
          </div>
          <div className="table-scroll">
            <table>
              <thead><tr><th>Task</th>{tab !== 'mine' && <th>Given to</th>}{tab !== 'given' && <th>Given by</th>}<th>Due</th><th>Priority</th><th>Status</th><th style={{ textAlign: 'right' }}>Actions</th></tr></thead>
              <tbody>
                {list.map((t) => (
                  <tr key={t.id} style={t.overdue ? { background: 'rgba(239,68,68,0.06)' } : undefined}>
                    <td><button type="button" className="link-button" style={{ textAlign: 'left', fontWeight: 600 }} onClick={() => setOpen(t)}>{t.title}</button>{t.details && <small style={{ display: 'block', maxWidth: 380, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.details}</small>}</td>
                    {tab !== 'mine' && <td>{t.assignedToName}</td>}
                    {tab !== 'given' && <td>{t.assignedByName}</td>}
                    <td>{t.dueOn ? <span className={t.overdue ? 'text-red' : ''}>{fmt(t.dueOn)}{t.overdue && <small>overdue</small>}</span> : '—'}</td>
                    <td><span className={t.priority === 'urgent' || t.priority === 'high' ? 'text-red' : ''}>{PRIORITY_LABEL[t.priority]}</span></td>
                    <td><strong className={STATUS_CLASS[t.status]}>{STATUS_LABEL[t.status]}</strong></td>
                    <td>
                      <div className="row-actions" style={{ justifyContent: 'flex-end' }}>
                        {t.comments > 0 && <span title="Comments" style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 12.5, color: '#64748b' }}><MessageSquare size={13} />{t.comments}</span>}
                        {t.assignedTo === me && t.status === 'open' && <QuickStatus id={t.id} to="in_progress" label="Start" onDone={() => router.refresh()} />}
                        {t.assignedTo === me && (t.status === 'open' || t.status === 'in_progress') && <QuickStatus id={t.id} to="done" label="Done" onDone={() => { notify('Task marked done'); router.refresh() }} />}
                        <button type="button" className="filter-button" onClick={() => setOpen(t)}>Open</button>
                      </div>
                    </td>
                  </tr>
                ))}
                {!list.length && <tr><td colSpan={7} style={{ textAlign: 'center', padding: 28, color: '#8b98aa' }}>{filtered ? 'No task matches the filters.' : show === 'active' ? 'No open tasks.' : 'No tasks here.'}</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {creating && <TaskForm row={null} receivers={receivers} today={today} onClose={() => setCreating(false)} onDone={(m) => { setCreating(false); notify(m); router.refresh() }} />}
      {open && <TaskDetail task={open} me={me} can={can} receivers={receivers} today={today} onClose={() => setOpen(null)} onChanged={(m) => { if (m) notify(m); router.refresh() }} />}
    </section>
  )
}

function QuickStatus({ id, to, label, onDone }: { id: string; to: TaskStatus; label: string; onDone: () => void }) {
  const [pending, start] = useTransition()
  const notify = useNotify()
  return <button type="button" className="filter-button" disabled={pending} onClick={() => start(async () => { const r = await setTaskStatusAction(id, to); if (!r.ok) notify(r.error); else onDone() })}>{to === 'done' ? <CheckCircle2 size={14} /> : <CircleDot size={14} />} {label}</button>
}

function TaskForm({ row, receivers, today, onClose, onDone }: { row: TaskRow | null; receivers: Person[]; today: string; onClose: () => void; onDone: (m: string) => void }) {
  const [f, setF] = useState({ assignedTo: row?.assignedTo ?? '', title: row?.title ?? '', details: row?.details ?? '', dueOn: row?.dueOn ?? '', priority: (row?.priority ?? 'normal') as TaskPriority })
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  const submit = () => start(async () => {
    setErr('')
    const data = { title: f.title, details: f.details || null, dueOn: f.dueOn || null, priority: f.priority }
    const r = row ? await updateTaskAction(row.id, data) : await createTaskAction({ ...data, assignedTo: f.assignedTo })
    if (!r.ok) return setErr(r.error)
    onDone(row ? 'Task saved' : `Task given to ${receivers.find((p) => p.id === f.assignedTo)?.name ?? 'them'}`)
  })
  return (
    <Modal title={row ? 'Edit task' : 'New task'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); submit() }}>
        <div className="wl-form">
          {!row && <label className="wide">Give to<span className="required-mark">*</span><select required value={f.assignedTo} onChange={(e) => setF({ ...f, assignedTo: e.target.value })}><option value="">Choose…</option>{receivers.map((p) => <option key={p.id} value={p.id}>{p.branch ? `${p.name} · ${p.branch}` : p.name}</option>)}</select></label>}
          <label className="wide">Task<span className="required-mark">*</span><input required minLength={2} maxLength={200} value={f.title} placeholder="e.g. Call back the 12 leads from yesterday's seminar" onChange={(e) => setF({ ...f, title: e.target.value })} /></label>
          <label className="wide">Details<textarea rows={4} maxLength={4000} value={f.details} placeholder="What exactly, how, anything they should know" onChange={(e) => setF({ ...f, details: e.target.value })} /></label>
          <label>Due date<DateInput type="date" value={f.dueOn} min={row ? undefined : today} onChange={(e) => setF({ ...f, dueOn: e.target.value })} /></label>
          <label>Priority<select value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value as TaskPriority })}>{(Object.keys(PRIORITY_LABEL) as TaskPriority[]).map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}</select></label>
        </div>
        <Err msg={err} />
        <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={pending}>{pending ? 'Saving…' : row ? 'Save' : 'Give task'}</button></div>
      </form>
    </Modal>
  )
}

function TaskDetail({ task: t, me, can, receivers, today, onClose, onChanged }: { task: TaskRow; me: string; can: Can; receivers: Person[]; today: string; onClose: () => void; onChanged: (m?: string) => void }) {
  const [comments, setComments] = useState<TaskComment[] | null>(null)
  const [text, setText] = useState('')
  const [err, setErr] = useState('')
  const [editing, setEditing] = useState(false)
  const [status, setStatus] = useState<TaskStatus>(t.status)
  const [pending, start] = useTransition()
  useEffect(() => { void taskCommentsAction(t.id).then((r) => (r.ok ? setComments(r.data ?? []) : setErr(r.error))) }, [t.id])
  const receiver = t.assignedTo === me
  const manager = t.assignedBy === me || can.anyone
  const move = (to: TaskStatus) => start(async () => {
    setErr('')
    const r = await setTaskStatusAction(t.id, to)
    if (!r.ok) return setErr(r.error)
    setStatus(to); onChanged(`Task ${STATUS_LABEL[to].toLowerCase()}`)
  })
  const comment = () => start(async () => {
    setErr('')
    const r = await addTaskCommentAction(t.id, text)
    if (!r.ok) return setErr(r.error)
    setComments(r.data ?? []); setText(''); onChanged()
  })
  if (editing) return <TaskForm row={t} receivers={receivers} today={today} onClose={() => setEditing(false)} onDone={(m) => { setEditing(false); onClose(); onChanged(m) }} />
  return (
    <Modal title={t.title} onClose={onClose} wide>
      <div style={{ display: 'grid', gap: 12 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, fontSize: 13.5 }}>
          <span>Given by <strong>{t.assignedByName}</strong> to <strong>{t.assignedToName}</strong></span>
          <span>Due <strong className={t.overdue ? 'text-red' : ''}>{t.dueOn ? fmt(t.dueOn) : 'no date'}</strong></span>
          <span>Priority <strong>{PRIORITY_LABEL[t.priority]}</strong></span>
          <span>Status <strong className={STATUS_CLASS[status]}>{STATUS_LABEL[status]}</strong></span>
        </div>
        {t.details && <p style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{t.details}</p>}
        <div className="row-actions">
          {receiver && status === 'open' && <button type="button" className="filter-button" disabled={pending} onClick={() => move('in_progress')}><CircleDot size={14} /> Start</button>}
          {receiver && (status === 'open' || status === 'in_progress') && <button type="button" className="button primary" disabled={pending} onClick={() => move('done')}><CheckCircle2 size={14} /> Mark done</button>}
          {(receiver || manager) && status === 'done' && <button type="button" className="filter-button" disabled={pending} onClick={() => move('open')}><RotateCcw size={14} /> Reopen</button>}
          {manager && status === 'cancelled' && <button type="button" className="filter-button" disabled={pending} onClick={() => move('open')}><RotateCcw size={14} /> Reopen</button>}
          {manager && (status === 'open' || status === 'in_progress') && <button type="button" className="filter-button" disabled={pending} onClick={() => move('cancelled')}><XCircle size={14} /> Cancel task</button>}
          {manager && <button type="button" className="filter-button" onClick={() => setEditing(true)}><Pencil size={14} /> Edit</button>}
        </div>
        <div>
          <h3 style={{ fontSize: 14, margin: '6px 0' }}>Comments</h3>
          {comments === null ? <p className="section-hint">Loading…</p> : !comments.length ? <p className="section-hint" style={{ margin: 0 }}>No comments yet.</p> : (
            <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 8, maxHeight: 280, overflowY: 'auto' }}>
              {comments.map((c) => <li key={c.id} style={{ background: c.userId === me ? 'rgba(59,130,246,0.07)' : 'rgba(148,163,184,0.12)', borderRadius: 8, padding: '8px 10px' }}>
                <div style={{ fontSize: 12, color: '#64748b' }}><strong style={{ color: 'inherit' }}>{c.name}</strong> · {when(c.createdAt)}</div>
                <div style={{ whiteSpace: 'pre-wrap', fontSize: 13.5 }}>{c.body}</div>
              </li>)}
            </ul>
          )}
          <form style={{ display: 'flex', gap: 8, marginTop: 10 }} onSubmit={(e) => { e.preventDefault(); if (text.trim()) comment() }}>
            <input style={{ flex: 1 }} value={text} maxLength={4000} placeholder="Write a comment…" onChange={(e) => setText(e.target.value)} />
            <button className="button primary" disabled={pending || !text.trim()}>Send</button>
          </form>
        </div>
        <Err msg={err} />
      </div>
    </Modal>
  )
}

/** The chart: a row per giver, a column per receiver; "To everyone" ticks the whole row. Saved as the changed ticks. */
function ChartEditor({ chart, onSaved }: { chart: TaskChart; onSaved: (m: string) => void }) {
  const key = (g: string, r: string) => `${g}>${r}`
  const initial = useMemo(() => new Set(chart.edges.map(([g, r]) => key(g, r))), [chart])
  const [on, setOn] = useState<Set<string>>(() => new Set(initial))
  const [err, setErr] = useState('')
  const [filter, setFilter] = useState('')
  const [pending, start] = useTransition()
  useEffect(() => setOn(new Set(initial)), [initial])
  const people = chart.people
  const rows = people.filter((p) => !filter || p.name.toLowerCase().includes(filter.toLowerCase()))
  const flip = (g: string, r: string) => setOn((s) => { const n = new Set(s); if (n.has(key(g, r))) n.delete(key(g, r)); else n.add(key(g, r)); return n })
  const others = (g: string) => people.filter((p) => p.id !== g)
  const allOn = (g: string) => others(g).every((p) => on.has(key(g, p.id)))
  const setRow = (g: string, v: boolean) => setOn((s) => { const n = new Set(s); for (const p of others(g)) { if (v) n.add(key(g, p.id)); else n.delete(key(g, p.id)) } return n })
  const add = [...on].filter((k) => !initial.has(k)).map((k) => k.split('>') as [string, string])
  const remove = [...initial].filter((k) => !on.has(k)).map((k) => k.split('>') as [string, string])
  const changed = add.length + remove.length
  const save = () => start(async () => {
    setErr('')
    const r = await saveTaskChartAction({ add, remove })
    if (!r.ok) return setErr(r.error)
    onSaved(`Task chart saved (${r.data?.added ?? 0} ticked, ${r.data?.removed ?? 0} unticked)`)
  })
  if (people.length < 2) return <div className="panel" style={{ padding: 20 }}>The branch needs at least two active staff logins for a task chart.</div>
  return (
    <div className="panel table-panel">
      <div className="panel-header">
        <div><h2>Task chart</h2><span>Each row is a giver; tick whom they may give tasks to. Managers can be ticked for each other. “Give tasks to anyone” (a tick in Roles & Permissions) needs no row here.</span></div>
        <div className="row-actions">
          <input value={filter} placeholder="Find a giver…" onChange={(e) => setFilter(e.target.value)} style={{ maxWidth: 180 }} />
          <button type="button" className="filter-button" disabled={!changed || pending} onClick={() => setOn(new Set(initial))}>Undo changes</button>
          <button type="button" className="button primary" disabled={!changed || pending} onClick={save}><Save size={15} /> {pending ? 'Saving…' : `Save${changed ? ` (${changed})` : ''}`}</button>
        </div>
      </div>
      <Err msg={err} />
      <div className="table-scroll">
        <table style={{ minWidth: 0 }}>
          <thead><tr><th style={{ position: 'sticky', left: 0, background: 'inherit', zIndex: 1 }}>Giver ↓ / gives to →</th><th>To everyone</th>
            {people.map((p) => <th key={p.id} style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)', whiteSpace: 'nowrap', fontSize: 12, padding: '8px 4px' }} title={p.name}>{p.name}</th>)}</tr></thead>
          <tbody>
            {rows.map((g) => (
              <tr key={g.id}>
                <td style={{ position: 'sticky', left: 0, background: 'var(--panel, #fff)', zIndex: 1 }}><strong>{g.name}</strong><small>{g.roles.join(', ')}</small></td>
                <td style={{ textAlign: 'center' }}><input type="checkbox" aria-label={`${g.name} gives tasks to everyone`} checked={allOn(g.id)} onChange={(e) => setRow(g.id, e.target.checked)} /></td>
                {people.map((r) => (
                  <td key={r.id} style={{ textAlign: 'center', padding: '4px' }}>
                    {r.id === g.id ? <span style={{ color: '#cbd5e1' }}>—</span>
                      : <input type="checkbox" aria-label={`${g.name} gives tasks to ${r.name}`} checked={on.has(key(g.id, r.id))} onChange={() => flip(g.id, r.id)} />}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/** My HR: the tasks given to me, open and in progress, with Start / Done and the full task (comments) one click away. */
export function MyTasksCard({ tasks, me, today, can }: { tasks: TaskRow[]; me: string; today: string; can: Can }) {
  const router = useNavRouter()
  const notify = useNotify()
  const [open, setOpen] = useState<TaskRow | null>(null)
  const overdue = tasks.filter((t) => t.overdue).length
  return (
    <div className="panel table-panel" style={{ marginTop: 16 }}>
      <div className="panel-header">
        <div><h2>My tasks</h2><span>{tasks.length ? <>{overdue ? <span className="text-red">{overdue} overdue · </span> : null}{tasks.length} open, urgent first.</> : 'Nothing given to you right now.'}</span></div>
        <a className="filter-button" href="/tasks">All tasks</a>
      </div>
      {tasks.length > 0 && (
        <div className="table-scroll">
          <table>
            <thead><tr><th>Task</th><th>Given by</th><th>Due</th><th>Priority</th><th>Status</th><th style={{ textAlign: 'right' }}>Actions</th></tr></thead>
            <tbody>
              {tasks.map((t) => (
                <tr key={t.id} style={t.overdue ? { background: 'rgba(239,68,68,0.06)' } : undefined}>
                  <td><button type="button" className="link-button" style={{ textAlign: 'left', fontWeight: 600 }} onClick={() => setOpen(t)}>{t.title}</button></td>
                  <td>{t.assignedByName}</td>
                  <td>{t.dueOn ? <span className={t.overdue ? 'text-red' : ''}>{fmt(t.dueOn)}</span> : '—'}</td>
                  <td><span className={t.priority === 'urgent' || t.priority === 'high' ? 'text-red' : ''}>{PRIORITY_LABEL[t.priority]}</span></td>
                  <td><strong className={STATUS_CLASS[t.status]}>{STATUS_LABEL[t.status]}</strong></td>
                  <td><div className="row-actions" style={{ justifyContent: 'flex-end' }}>
                    {t.status === 'open' && <QuickStatus id={t.id} to="in_progress" label="Start" onDone={() => router.refresh()} />}
                    <QuickStatus id={t.id} to="done" label="Done" onDone={() => { notify('Task marked done'); router.refresh() }} />
                  </div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {open && <TaskDetail task={open} me={me} can={can} receivers={[]} today={today} onClose={() => setOpen(null)} onChanged={(m) => { if (m) notify(m); router.refresh() }} />}
    </div>
  )
}
