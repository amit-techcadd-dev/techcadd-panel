'use client'
// Tasks → Report: the tasks given in a period as charts — given, pending, overdue, done (on time or late), cancelled —
// with filters, and every employee's figures. Clicking an employee opens their own page: the same charts for them, every
// task they have, and the daily work they wrote. The period lives in the address (?from=&to=); the rest is on the page.
import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, CalendarClock, LifeBuoy, Users } from 'lucide-react'
import { taskWorkAction } from '@/app/hr-task-actions'
import { DateInput } from '@/components/date-input'
import { Cell, Donut, HBars, Lines } from '@/components/graphs-panel'
import type { TaskKind, TaskPriority, TaskRow, TaskStatus, TaskWork } from '@/modules/hr/tasks'

const STATUS_LABEL: Record<TaskStatus, string> = { open: 'Open', in_progress: 'In progress', done: 'Done', cancelled: 'Cancelled' }
const STATUS_CLASS: Record<TaskStatus, string> = { open: 'text-amber', in_progress: 'text-blue', done: 'text-green', cancelled: '' }
const PRIORITY_LABEL: Record<TaskPriority, string> = { low: 'Low', normal: 'Normal', high: 'High', urgent: 'Urgent' }
const PRIORITY_COLOR: Record<TaskPriority, string> = { low: '#94a3b8', normal: '#3b82f6', high: '#f59e0b', urgent: '#ef4444' }
const C = { given: '#6366f1', pending: '#f59e0b', overdue: '#ef4444', done: '#10b981', late: '#f97316', cancelled: '#94a3b8' }

const istDay = (iso: string) => new Date(Date.parse(iso) + 19_800_000).toISOString().slice(0, 10)
const shift = (k: string, n: number) => new Date(Date.parse(`${k}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
const long = (k: string) => new Date(`${k}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
const dayName = (k: string) => new Date(`${k}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
const monName = (k: string) => new Date(`${k}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short', year: '2-digit' })
const pct = (a: number, b: number) => (b ? Math.round((a * 100) / b) : 0)

type Kind = '' | TaskKind | 'team' | 'help'
type Show = '' | 'pending' | 'overdue' | 'done' | 'late' | 'cancelled'
const live = (t: TaskRow) => t.status === 'open' || t.status === 'in_progress'
/** done after its due day (a one-time task with a due day) */
const lateDone = (t: TaskRow) => t.status === 'done' && !!t.dueOn && !!t.doneAt && istDay(t.doneAt) > t.dueOn
/** everyone doing a task: the person given it and the team */
const doers = (t: TaskRow) => [{ id: t.assignedTo, name: t.assignedToName }, ...t.members]

/** The figures of a set of tasks: each task is in exactly one of pending / overdue / done / cancelled. */
function figures(list: TaskRow[]) {
  const f = { given: list.length, pending: 0, inProgress: 0, overdue: 0, done: 0, late: 0, cancelled: 0, help: 0, missed: 0, daily: 0 }
  for (const t of list) {
    if (live(t)) { if (t.overdue) f.overdue++; else f.pending++; if (t.status === 'in_progress') f.inProgress++ }
    else if (t.status === 'done') { f.done++; if (lateDone(t)) f.late++ }
    else f.cancelled++
    if (t.helpAt) f.help++
    if (t.kind === 'daily') { f.daily++; f.missed += t.missedDays }
  }
  return f
}

/** Given and done per day (or per month for a long period). */
function trend(list: TaskRow[], from: string, to: string) {
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1
  const byMonth = days > 92
  const keys: string[] = []
  for (let d = from; d <= to; d = shift(d, 1)) { const k = byMonth ? d.slice(0, 7) : d; if (keys[keys.length - 1] !== k) keys.push(k) }
  const at = new Map(keys.map((k) => [k, { key: k, given: 0, done: 0, overdue: 0 }]))
  const key = (d: string) => (byMonth ? d.slice(0, 7) : d)
  for (const t of list) {
    const g = at.get(key(istDay(t.createdAt))); if (g) g.given++
    if (t.status === 'done' && t.doneAt) { const d = at.get(key(istDay(t.doneAt))); if (d) d.done++ }
    if (t.overdue && t.dueOn) { const o = at.get(key(t.dueOn)); if (o) o.overdue++ }
  }
  return { series: [...at.values()], name: byMonth ? monName : dayName, by: byMonth ? 'month' : 'day' }
}
const TREND = [
  { key: 'given', label: 'Given', color: C.given },
  { key: 'done', label: 'Done', color: C.done },
  { key: 'overdue', label: 'Overdue (by due day)', color: C.overdue },
] as const

function Tiles({ f }: { f: ReturnType<typeof figures> }) {
  return (
    <div className="table-summary">
      <div><strong>{f.given}</strong><span>Tasks given</span></div>
      <div><strong className="text-amber">{f.pending}</strong><span>Pending ({f.inProgress} in progress)</span></div>
      <div><strong className={f.overdue ? 'text-red' : ''}>{f.overdue}</strong><span>Overdue</span></div>
      <div><strong className="text-green">{f.done}</strong><span>Done</span></div>
      <div><strong>{pct(f.done - f.late, f.done)}%</strong><span>Done on time{f.late ? ` (${f.late} late)` : ''}</span></div>
      <div><strong>{pct(f.done, f.given - f.cancelled)}%</strong><span>Completion</span></div>
      <div><strong>{f.cancelled}</strong><span>Cancelled</span></div>
      {f.help > 0 && <div><strong className="text-red">{f.help}</strong><span>Help asked</span></div>}
      {f.daily > 0 && <div><strong className={f.missed ? 'text-red' : ''}>{f.missed}</strong><span>Daily updates missed</span></div>}
    </div>
  )
}

function StatusDonut({ f }: { f: ReturnType<typeof figures> }) {
  return <Donut unit="tasks" items={[
    { name: 'Pending', value: f.pending, color: C.pending }, { name: 'Overdue', value: f.overdue, color: C.overdue },
    { name: 'Done on time', value: f.done - f.late, color: C.done }, { name: 'Done late', value: f.late, color: C.late },
    { name: 'Cancelled', value: f.cancelled, color: C.cancelled },
  ]} />
}
function PriorityDonut({ list }: { list: TaskRow[] }) {
  return <Donut unit="tasks" items={(Object.keys(PRIORITY_LABEL) as TaskPriority[]).map((p) => ({ name: PRIORITY_LABEL[p], value: list.filter((t) => t.priority === p).length, color: PRIORITY_COLOR[p] }))} />
}
const Legend = () => <div className="chart-legend">{TREND.map((l) => <span key={l.key}><i style={{ background: l.color }} />{l.label}</span>)}</div>

export function TaskReport({ tasks, from, to, today, onPeriod, onOpen }: {
  tasks: TaskRow[]; from: string; to: string; today: string
  onPeriod: (from: string, to: string) => void; onOpen: (t: TaskRow) => void
}) {
  const [giver, setGiver] = useState('')
  const [pri, setPri] = useState('')
  const [kind, setKind] = useState<Kind>('')
  const [show, setShow] = useState<Show>('')
  const [emp, setEmp] = useState('')

  const list = tasks.filter((t) => (!giver || t.assignedBy === giver) && (!pri || t.priority === pri)
    && (!kind || (kind === 'team' ? t.team : kind === 'help' ? !!t.helpAt : t.kind === kind))
    && (!show || (show === 'pending' ? live(t) && !t.overdue : show === 'overdue' ? live(t) && t.overdue : show === 'done' ? t.status === 'done' : show === 'late' ? lateDone(t) : t.status === 'cancelled')))
  const filtered = !!(giver || pri || kind || show)

  const givers = useMemo(() => [...new Map(tasks.map((t) => [t.assignedBy, t.assignedByName])).entries()].sort((a, b) => a[1].localeCompare(b[1])), [tasks])
  // every employee given a task in the list (the person and the team), with their figures
  const people = useMemo(() => {
    const m = new Map<string, { id: string; name: string; tasks: TaskRow[]; gave: number }>()
    for (const t of list) for (const p of doers(t)) {
      const e = m.get(p.id) ?? { id: p.id, name: p.name, tasks: [], gave: 0 }
      e.tasks.push(t); m.set(p.id, e)
    }
    for (const t of list) { const e = m.get(t.assignedBy); if (e) e.gave++ }
    return [...m.values()].map((e) => ({ ...e, f: figures(e.tasks) })).sort((a, b) => b.f.overdue - a.f.overdue || b.f.pending - a.f.pending || b.f.given - a.f.given || a.name.localeCompare(b.name))
  }, [list]) // eslint-disable-line react-hooks/exhaustive-deps

  const f = figures(list)
  const tr = trend(list, from, to)
  const presets: [string, string, string][] = [
    ['Last 7 days', shift(today, -6), today], ['Last 30 days', shift(today, -29), today], ['This month', `${today.slice(0, 8)}01`, today],
    ['Last 3 months', shift(today, -89), today], ['This year (Apr–Mar)', `${Number(today.slice(5, 7)) >= 4 ? today.slice(0, 4) : Number(today.slice(0, 4)) - 1}-04-01`, today],
  ]
  const active = presets.find(([, a, b]) => a === from && b === to)?.[0]
  const person = emp ? people.find((p) => p.id === emp) ?? null : null
  const max = (k: 'given' | 'pending' | 'overdue' | 'done') => Math.max(1, ...people.map((p) => p.f[k]))

  return (
    <>
      <div className="panel col-filters">
        <div className="col-presets" role="group" aria-label="Period">{presets.map(([label, a, b]) => <button key={label} type="button" className={active === label ? 'on' : ''} onClick={() => onPeriod(a, b)}>{label}</button>)}</div>
        <div className="col-controls">
          <label>Given from<DateInput type="date" value={from} max={today} onChange={(e) => e.target.value && onPeriod(e.target.value, e.target.value > to ? e.target.value : to)} /></label>
          <label>to<DateInput type="date" value={to} min={from} max={today} onChange={(e) => e.target.value && onPeriod(from, e.target.value)} /></label>
        </div>
      </div>
      <div className="table-toolbar" style={{ gap: 8, flexWrap: 'wrap', padding: 0 }}>
        <select value={emp} onChange={(e) => setEmp(e.target.value)} aria-label="Employee"><option value="">Every employee</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        <select value={show} onChange={(e) => setShow(e.target.value as Show)} aria-label="Status"><option value="">Any status</option><option value="pending">Pending</option><option value="overdue">Overdue</option><option value="done">Done</option><option value="late">Done late</option><option value="cancelled">Cancelled</option></select>
        <select value={giver} onChange={(e) => setGiver(e.target.value)} aria-label="Given by"><option value="">Given by anyone</option>{givers.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select>
        <select value={pri} onChange={(e) => setPri(e.target.value)} aria-label="Priority"><option value="">Any priority</option>{(Object.keys(PRIORITY_LABEL) as TaskPriority[]).map((k) => <option key={k} value={k}>{PRIORITY_LABEL[k]}</option>)}</select>
        <select value={kind} onChange={(e) => setKind(e.target.value as Kind)} aria-label="Type"><option value="">Any type</option><option value="once">One time</option><option value="daily">Daily</option><option value="team">Team tasks</option><option value="help">Help asked</option></select>
        {filtered && <button type="button" className="filter-button" onClick={() => { setGiver(''); setPri(''); setKind(''); setShow('') }}>Clear · {list.length} of {tasks.length}</button>}
      </div>

      {person ? <Employee key={person.id} p={person} from={from} to={to} onBack={() => setEmp('')} onOpen={onOpen} /> : (<>
        <Tiles f={f} />
        <div className="panel">
          <div className="panel-header"><div><h2>Tasks per {tr.by}</h2><span>Tasks given, tasks done, and the open tasks now overdue by their due {tr.by}, from {long(from)} to {long(to)}.</span></div><Legend /></div>
          <Lines series={tr.series} lines={TREND} name={tr.name} />
        </div>
        <div className="col-grid">
          <div className="panel"><div className="panel-header"><div><h2>Where the tasks stand</h2><span>Each task once: pending, overdue, done on time or late, cancelled.</span></div></div><StatusDonut f={f} /></div>
          <div className="panel"><div className="panel-header"><div><h2>By priority</h2><span>The tasks of the period by how urgent they were given.</span></div></div><PriorityDonut list={list} /></div>
        </div>
        <div className="col-grid">
          <div className="panel"><div className="panel-header"><div><h2>Pending per employee</h2><span>Open and in-progress tasks still to do (overdue in the next chart).</span></div></div>
            <HBars items={people.map((p) => ({ name: p.name, value: p.f.pending }))} color={C.pending} /></div>
          <div className="panel"><div className="panel-header"><div><h2>Overdue per employee</h2><span>Past their due day, or a daily task with today’s update not written.</span></div></div>
            <HBars items={people.map((p) => ({ name: p.name, value: p.f.overdue }))} color={C.overdue} /></div>
          <div className="panel"><div className="panel-header"><div><h2>Done per employee</h2><span>Tasks finished; the note says how many were late.</span></div></div>
            <HBars items={[...people].sort((a, b) => b.f.done - a.f.done).map((p) => ({ name: p.name, value: p.f.done, note: p.f.late ? `${p.f.late} late` : 'all on time' }))} color={C.done} /></div>
          <div className="panel"><div className="panel-header"><div><h2>Given by</h2><span>Who gave the period’s tasks.</span></div></div>
            <HBars items={givers.map(([id, n]) => ({ name: n, value: list.filter((t) => t.assignedBy === id).length })).sort((a, b) => b.value - a.value)} color={C.given} /></div>
        </div>
        <div className="panel table-panel">
          <div className="panel-header"><div><h2>Employees</h2><span>Click an employee for their own report: charts, every task and the daily work they wrote.</span></div></div>
          <div className="table-scroll"><table>
            <thead><tr><th>Employee</th><th>Given</th><th>Pending</th><th>Overdue</th><th>Done</th><th>On time</th><th>Completion</th><th>Daily missed</th></tr></thead>
            <tbody>
              {people.map((p) => (
                <tr key={p.id} style={{ cursor: 'pointer' }} onClick={() => setEmp(p.id)}>
                  <td><button type="button" className="link-button" style={{ fontWeight: 600, textAlign: 'left' }} onClick={(e) => { e.stopPropagation(); setEmp(p.id) }}>{p.name}</button>{p.f.help > 0 && <small className="text-red"><LifeBuoy size={12} /> help asked</small>}</td>
                  <td><Cell v={p.f.given} max={max('given')} /></td>
                  <td><Cell v={p.f.pending} max={max('pending')} /></td>
                  <td className={p.f.overdue ? 'text-red' : ''}><Cell v={p.f.overdue} max={max('overdue')} /></td>
                  <td><Cell v={p.f.done} max={max('done')} /></td>
                  <td>{p.f.done ? `${pct(p.f.done - p.f.late, p.f.done)}%` : '—'}</td>
                  <td>{pct(p.f.done, p.f.given - p.f.cancelled)}%</td>
                  <td className={p.f.missed ? 'text-red' : ''}>{p.f.daily ? p.f.missed : '—'}</td>
                </tr>
              ))}
              {!people.length && <tr><td colSpan={8} style={{ textAlign: 'center', padding: 28, color: '#8b98aa' }}>{filtered ? 'No task matches the filters.' : 'No tasks were given in this period.'}</td></tr>}
            </tbody>
          </table></div>
        </div>
      </>)}
    </>
  )
}

/** One employee: their figures and charts, every task they have in the period, and the daily work they wrote. */
/** One person's tasks report on their staff page (Users & Staff -> a name): the same as Tasks -> Report -> the employee. */
export function PersonTasks({ id, name, tasks, gave, from, to }: { id: string; name: string; tasks: TaskRow[]; gave: number; from: string; to: string }) {
  return <Employee p={{ id, name, tasks, gave, f: figures(tasks) }} from={from} to={to} />
}

function Employee({ p, from, to, onBack, onOpen }: {
  p: { id: string; name: string; tasks: TaskRow[]; gave: number; f: ReturnType<typeof figures> }; from: string; to: string
  onBack?: () => void; onOpen?: (t: TaskRow) => void
}) {
  const [work, setWork] = useState<TaskWork[] | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    let on = true
    taskWorkAction(p.id, from, to).then((r) => { if (!on) return; if (r.ok) setWork(r.data ?? []); else setErr(r.error) })
    return () => { on = false }
  }, [p.id, from, to])
  const tr = trend(p.tasks, from, to)
  const byDay = useMemo(() => {
    const m = new Map<string, TaskWork[]>()
    for (const w of work ?? []) m.set(w.day, [...(m.get(w.day) ?? []), w])
    return [...m.entries()]
  }, [work])
  const sorted = [...p.tasks].sort((a, b) => Number(b.overdue) - Number(a.overdue) || Number(live(b)) - Number(live(a)) || b.createdAt.localeCompare(a.createdAt))
  const fromWork = (id: string) => p.tasks.find((t) => t.id === id)

  return (<>
    <div className="panel" style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
      {onBack && <button type="button" className="filter-button" onClick={onBack}><ArrowLeft size={14} /> Every employee</button>}
      <div><h2 style={{ margin: 0 }}>{p.name}</h2><span className="section-hint">Tasks given to {p.name} from {long(from)} to {long(to)}{p.gave ? ` · ${p.name} gave ${p.gave} of them to others` : ''}.</span></div>
    </div>
    <Tiles f={p.f} />
    <div className="panel">
      <div className="panel-header"><div><h2>{p.name}: tasks per {tr.by}</h2><span>Given to them, done by them, and their open tasks overdue by due {tr.by}.</span></div><Legend /></div>
      <Lines series={tr.series} lines={TREND} name={tr.name} />
    </div>
    <div className="col-grid">
      <div className="panel"><div className="panel-header"><div><h2>Where their tasks stand</h2><span>Pending, overdue, done on time or late, cancelled.</span></div></div><StatusDonut f={p.f} /></div>
      <div className="panel"><div className="panel-header"><div><h2>By priority</h2><span>How urgent their tasks were.</span></div></div><PriorityDonut list={p.tasks} /></div>
    </div>
    <div className="panel table-panel">
      <div className="panel-header"><div><h2>Their tasks</h2><span>{p.tasks.length} task{p.tasks.length === 1 ? '' : 's'}, overdue and open first. Open one for its comments, files and daily updates.</span></div></div>
      <div className="table-scroll"><table>
        <thead><tr><th>Task</th><th>Given by</th><th>Given on</th><th>Due</th><th>Priority</th><th>Status</th><th>Done on</th></tr></thead>
        <tbody>
          {sorted.map((t) => (
            <tr key={t.id} style={t.overdue ? { background: 'rgba(239,68,68,0.06)' } : undefined}>
              <td>{onOpen ? <button type="button" className="link-button" style={{ textAlign: 'left', fontWeight: 600 }} onClick={() => onOpen(t)}>{t.title}</button> : <strong>{t.title}</strong>}
                <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 2 }}>
                  {t.kind === 'daily' && <small className={t.missedDays ? 'text-red' : ''}><CalendarClock size={12} /> Daily{t.missedDays ? ` · missed ${t.missedDays} day${t.missedDays === 1 ? '' : 's'}` : ''}</small>}
                  {t.team && <small><Users size={12} /> Team of {t.members.length + 1}</small>}
                  {t.helpAt && <small className="text-red"><LifeBuoy size={12} /> Help asked</small>}
                </span></td>
              <td>{t.assignedByName}</td>
              <td>{long(istDay(t.createdAt))}</td>
              <td>{t.kind === 'daily' ? <span className={t.overdue ? 'text-red' : ''}>Every day{t.untilOn ? <small>until {long(t.untilOn)}</small> : null}</span> : t.dueOn ? <span className={t.overdue ? 'text-red' : ''}>{long(t.dueOn)}{t.overdue && <small>overdue</small>}</span> : '—'}</td>
              <td><span style={{ color: PRIORITY_COLOR[t.priority] }}>{PRIORITY_LABEL[t.priority]}</span></td>
              <td><strong className={STATUS_CLASS[t.status]}>{STATUS_LABEL[t.status]}</strong></td>
              <td>{t.doneAt ? <span className={lateDone(t) ? 'text-red' : ''}>{long(istDay(t.doneAt))}{lateDone(t) && <small>late</small>}</span> : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
    </div>
    <div className="panel">
      <div className="panel-header"><div><h2>Daily work</h2><span>What {p.name} wrote they did each day on their daily tasks, from {long(from)} to {long(to)}.</span></div></div>
      {err ? <p className="text-red" style={{ margin: 0 }}>{err}</p> : !work ? <p className="section-hint" style={{ margin: 0 }}>Loading…</p> : !byDay.length ? <p className="section-hint" style={{ margin: 0 }}>No daily updates written in this period.</p> : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 12 }}>
          {byDay.map(([d, ws]) => (
            <li key={d}>
              <strong>{new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</strong>
              <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
                {ws.map((w) => { const t = fromWork(w.taskId); return (
                  <li key={w.taskId} style={{ whiteSpace: 'pre-wrap' }}>
                    {t && onOpen ? <button type="button" className="link-button" style={{ fontWeight: 600 }} onClick={() => onOpen(t)}>{w.title}</button> : <b>{w.title}</b>}: {w.note}
                  </li>) })}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </div>
  </>)
}
