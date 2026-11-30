'use client'
// Tasks: given to me, given by me, all of the branch, and the task chart (who may give tasks to whom). The giver picks
// only from the people the chart (or "Give tasks to anyone") allows; the receiver moves the task on; both comment.
import { useEffect, useMemo, useState, useTransition } from 'react'
import { usePathname } from 'next/navigation'
import { CalendarClock, CheckCircle2, CircleDot, FileText, LifeBuoy, Link2, MessageSquare, Mic, Paperclip, Pencil, Plus, RotateCcw, Save, Users, XCircle } from 'lucide-react'
import {
  addTaskCommentAction, addTaskDayAction, askTaskHelpAction, createTaskAction, saveTaskChartAction, setTaskStatusAction, taskCommentsAction, taskExtrasAction, updateTaskAction,
} from '@/app/hr-task-actions'
import { RichText, RichTextEditor } from '@/components/rich-text'
import { TaskReport } from '@/components/task-report'
import { VoicePlayer, VoiceRecorder, voiceLength, type VoiceNote } from '@/components/voice-recorder'
import { DateInput } from '@/components/date-input'
import { Err, Modal } from '@/components/modal'
import { useNavRouter } from '@/components/nav-progress'
import { useNotify } from '@/components/panel-shell'
import type { Person, TaskChart, TaskComment, TaskDay, TaskFile, TaskKind, TaskPriority, TaskRow, TaskStatus } from '@/modules/hr/tasks'

type Can = { all: boolean; chart: boolean; anyone: boolean }
const STATUS_LABEL: Record<TaskStatus, string> = { open: 'Open', in_progress: 'In progress', done: 'Done', cancelled: 'Cancelled' }
const STATUS_CLASS: Record<TaskStatus, string> = { open: 'text-amber', in_progress: 'text-blue', done: 'text-green', cancelled: '' }
const PRIORITY_LABEL: Record<TaskPriority, string> = { low: 'Low', normal: 'Normal', high: 'High', urgent: 'Urgent' }
const fmt = (k: string) => new Date(`${k}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })

export function TasksPanel({ tab, show, me, today, tasks, receivers, chart, chartError, can, manager, from = '', to = '' }: {
  manager?: boolean; from?: string; to?: string
  tab: string; show: string; me: string; today: string; tasks: TaskRow[]; receivers: Person[]
  chart: TaskChart | null; chartError: string; can: Can
}) {
  const router = useNavRouter()
  const path = usePathname()
  const notify = useNotify()
  const go = (patch: Partial<{ tab: string; show: string; from: string; to: string }>) => {
    const v = { tab, show, ...(tab === 'report' && patch.tab === undefined ? { from, to } : {}), ...patch }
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
  const [fkind, setFkind] = useState<'' | TaskKind | 'team' | 'help'>('')
  const whoOf = (t: TaskRow) => (tab === 'mine' ? t.assignedByName : t.assignedToName)
  const others = useMemo(() => [...new Set(tasks.map(whoOf).filter(Boolean))].sort(), [tasks, tab]) // eslint-disable-line react-hooks/exhaustive-deps
  const list = tasks.filter((t) => (!fq || `${t.title} ${t.details ?? ''}`.toLowerCase().includes(fq.toLowerCase()))
    && (!fwho || whoOf(t) === fwho || (tab === 'all' && (t.assignedByName === fwho || t.assignedToName === fwho)))
    && (!fpri || t.priority === fpri) && (!flate || t.overdue)
    && (!ffrom || (t.dueOn ?? '') >= ffrom) && (!fto || (!!t.dueOn && t.dueOn <= fto))
    && (!fkind || (fkind === 'team' ? t.team : fkind === 'help' ? !!t.helpAt : t.kind === fkind)))
  const filtered = !!(fq || fwho || fpri || flate || ffrom || fto || fkind)
  const helpAsked = tasks.filter((t) => t.helpAt && t.assignedBy === me).length
  const overdue = tasks.filter((t) => t.overdue).length
  const tabs: [string, string][] = [['mine', 'Given to me'], ['given', 'Given by me'], ...(can.all ? [['all', 'All of the branch'] as [string, string]] : []), ['report', 'Report'], ...(can.chart ? [['chart', 'Task chart'] as [string, string]] : [])]

  return (
    <section className="page-container table-page col-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">HR / Tasks</p>
          <h1>Tasks</h1>
          <p className="subheading">Tasks given to you and by you. {manager ? `You are a manager: you can give tasks to the staff of every branch (${receivers.length} ${receivers.length === 1 ? 'person' : 'people'}) with “Give a task”.` : receivers.length ? `You may give tasks to ${receivers.length} ${receivers.length === 1 ? 'person' : 'people'} with “Give a task”.` : 'Nobody is ticked for you on the task chart yet, so you cannot give tasks (HR can mark you as a manager, or tick people for you on the task chart).'}</p>
        </div>
        <div className="row-actions">
          {receivers.length > 0 && <button type="button" className="button primary" onClick={() => setCreating(true)}><Plus size={16} /> Give a task</button>}
        </div>
      </div>

      <div className="cd-tabs" role="tablist">
        {tabs.map(([k, label]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => go({ tab: k })}>{label}{tab === k && k !== 'chart' && k !== 'report' && <b>{tasks.length}</b>}</button>)}
      </div>

      {tab === 'report' ? <TaskReport tasks={tasks} from={from} to={to} today={today} onPeriod={(f, t) => go({ from: f, to: t })} onOpen={setOpen} /> : tab === 'chart' ? (chart ? <ChartEditor chart={chart} onSaved={(m) => { notify(m); router.refresh() }} /> : <div className="panel" style={{ padding: 20 }}>{chartError || 'The task chart could not be opened.'}</div>) : (
        <div className="panel table-panel">
          <div className="panel-header">
            <div><h2>{tabs.find(([k]) => k === tab)?.[1]}</h2><span>{helpAsked ? <button type="button" className="link-button text-red" onClick={() => setFkind('help')}><LifeBuoy size={13} /> {helpAsked} asked you for help · </button> : null}{overdue ? <span className="text-red">{overdue} overdue · </span> : null}Open and in-progress first, urgent first. A daily task is overdue when today’s update is not written.</span></div>
            <div className="col-presets" role="group" aria-label="Show">
              {([['active', 'Open'], ['closed', 'Done & cancelled'], ['all', 'All']] as const).map(([k, label]) => <button key={k} type="button" className={show === k ? 'on' : ''} onClick={() => go({ show: k })}>{label}</button>)}
            </div>
          </div>
          <div className="table-toolbar" style={{ gap: 8, flexWrap: 'wrap' }}>
            <input placeholder="Search tasks" value={fq} onChange={(e) => setFq(e.target.value)} style={{ minWidth: 200 }} />
            <select value={fwho} onChange={(e) => setFwho(e.target.value)} aria-label="Person"><option value="">{tab === 'mine' ? 'Given by anyone' : tab === 'given' ? 'Given to anyone' : 'Anyone'}</option>{others.map((n) => <option key={n}>{n}</option>)}</select>
            <select value={fpri} onChange={(e) => setFpri(e.target.value)} aria-label="Priority"><option value="">Any priority</option>{(Object.keys(PRIORITY_LABEL) as TaskPriority[]).map((k) => <option key={k} value={k}>{PRIORITY_LABEL[k]}</option>)}</select>
            <select value={fkind} onChange={(e) => setFkind(e.target.value as typeof fkind)} aria-label="Type"><option value="">Any type</option><option value="once">One time</option><option value="daily">Daily</option><option value="team">Team tasks</option><option value="help">Help asked</option></select>
            <label className="filter-button" style={{ gap: 6 }}><input type="checkbox" checked={flate} onChange={(e) => setFlate(e.target.checked)} /> Overdue only</label>
            <label className="filter-button" style={{ gap: 6 }}>Due from<input type="date" value={ffrom} onChange={(e) => setFfrom(e.target.value)} style={{ border: 0, background: 'transparent' }} /></label>
            <label className="filter-button" style={{ gap: 6 }}>to<input type="date" value={fto} onChange={(e) => setFto(e.target.value)} style={{ border: 0, background: 'transparent' }} /></label>
            {filtered && <button type="button" className="filter-button" onClick={() => { setFq(''); setFwho(''); setFpri(''); setFlate(false); setFfrom(''); setFto(''); setFkind('') }}>Clear · {list.length} of {tasks.length}</button>}
          </div>
          <div className="table-scroll">
            <table>
              <thead><tr><th>Task</th>{tab !== 'mine' && <th>Given to</th>}{tab !== 'given' && <th>Given by</th>}<th>Due</th><th>Priority</th><th>Status</th><th style={{ textAlign: 'right' }}>Actions</th></tr></thead>
              <tbody>
                {list.map((t) => (
                  <tr key={t.id} style={t.overdue ? { background: 'rgba(239,68,68,0.06)' } : undefined}>
                    <td><button type="button" className="link-button" style={{ textAlign: 'left', fontWeight: 600 }} onClick={() => setOpen(t)}>{t.title}</button>
                      <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 2 }}>
                        {t.kind === 'daily' && <small className={t.todayDone ? 'text-green' : 'text-red'}><CalendarClock size={12} /> Daily · {t.todayDone ? 'today written' : 'today not written'}{t.missedDays ? ` · missed ${t.missedDays} day${t.missedDays === 1 ? '' : 's'}` : ''}</small>}
                        {t.team && <small><Users size={12} /> Team of {t.members.length + 1}</small>}
                        {t.files > 0 && <small><Paperclip size={12} /> {t.files}</small>}
                        {t.link && <small><Link2 size={12} /> link</small>}
                        {t.helpAt && <small className="text-red"><LifeBuoy size={12} /> Help asked</small>}
                      </span></td>
                    {tab !== 'mine' && <td>{t.assignedToName}{t.team && t.members.length > 0 && <small>+ {t.members.map((m) => m.name).join(', ')}</small>}</td>}
                    {tab !== 'given' && <td>{t.assignedByName}</td>}
                    <td>{t.kind === 'daily' ? <span className={t.overdue ? 'text-red' : ''}>Every day{t.untilOn ? <small>until {fmt(t.untilOn)}</small> : null}{t.overdue && <small>overdue today</small>}</span> : t.dueOn ? <span className={t.overdue ? 'text-red' : ''}>{fmt(t.dueOn)}{t.overdue && <small>overdue</small>}</span> : '—'}</td>
                    <td><span className={t.priority === 'urgent' || t.priority === 'high' ? 'text-red' : ''}>{PRIORITY_LABEL[t.priority]}</span></td>
                    <td><strong className={STATUS_CLASS[t.status]}>{STATUS_LABEL[t.status]}</strong></td>
                    <td>
                      <div className="row-actions" style={{ justifyContent: 'flex-end' }}>
                        {t.comments > 0 && <span title="Comments" style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 12.5, color: '#64748b' }}><MessageSquare size={13} />{t.comments}</span>}
                        {t.kind !== 'daily' && t.assignedTo === me && t.status === 'open' && <QuickStatus id={t.id} to="in_progress" label="Start" onDone={() => router.refresh()} />}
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

/** Upload files to tasks (PDF, pictures or a voice note with its length; 5 MB each), one request each. */
async function uploadFiles(taskIds: string[], files: (File | VoiceNote)[]): Promise<string | null> {
  for (const id of taskIds) for (const x of files) {
    const f = x instanceof File ? x : x.file
    const fd = new FormData(); fd.set('taskId', id); fd.set('file', f)
    if (!(x instanceof File)) fd.set('seconds', String(x.secs))
    const r = await fetch('/api/task-files', { method: 'POST', body: fd }).then((x) => x.json()).catch(() => ({ ok: false, error: 'Upload failed' }))
    if (!r.ok) return `${x instanceof File ? f.name : 'Voice note'}: ${r.error}`
  }
  return null
}
const isVoice = (f: { mime: string }) => f.mime.startsWith('audio/')

function TaskForm({ row, receivers, today, onClose, onDone }: { row: TaskRow | null; receivers: Person[]; today: string; onClose: () => void; onDone: (m: string) => void }) {
  const [f, setF] = useState({ title: row?.title ?? '', details: row?.details ?? '', dueOn: row?.dueOn ?? '', priority: (row?.priority ?? 'normal') as TaskPriority,
    kind: (row?.kind ?? 'once') as TaskKind, untilOn: row?.untilOn ?? '', link: row?.link ?? '' })
  const [to, setTo] = useState<string[]>(row ? [row.assignedTo] : [])
  const [mode, setMode] = useState<'each' | 'team'>('each')
  const [find, setFind] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [voice, setVoice] = useState<VoiceNote | null>(null)
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  const pick = (id: string, on: boolean) => setTo(on ? [...to, id] : to.filter((x) => x !== id))
  const shown = receivers.filter((p) => !find || `${p.name} ${p.branch ?? ''}`.toLowerCase().includes(find.toLowerCase()))
  const submit = () => start(async () => {
    setErr('')
    if (!row && !to.length) return setErr('Pick whom to give it to')
    if (files.some((x) => x.size > 5 * 1024 * 1024)) return setErr('Files must be 5 MB or smaller')
    const data = { title: f.title, details: f.details || null, dueOn: f.kind === 'once' ? f.dueOn || null : null, priority: f.priority, kind: f.kind, untilOn: f.kind === 'daily' ? f.untilOn || null : null, link: f.link || null }
    const r = row ? await updateTaskAction(row.id, data) : await createTaskAction({ ...data, assignees: to, mode })
    if (!r.ok) return setErr(r.error)
    const ids = row ? [row.id] : ((r.data as { ids?: string[] } | undefined)?.ids ?? [])
    const all: (File | VoiceNote)[] = [...files, ...(voice ? [voice] : [])]
    if (all.length) { const e = await uploadFiles(ids, all); if (e) return setErr(`The task was ${row ? 'saved' : 'given'}, but a file did not upload: ${e}`) }
    const names = to.map((id) => receivers.find((p) => p.id === id)?.name ?? '').filter(Boolean)
    onDone(row ? 'Task saved' : to.length === 1 ? `Task given to ${names[0] ?? 'them'}` : mode === 'team' ? `Team task given to ${names.length} people` : `Task given to ${names.length} people (each their own)`)
  })
  return (
    <Modal title={row ? 'Edit task' : 'Give a task'} onClose={onClose} wide>
      <form onSubmit={(e) => { e.preventDefault(); submit() }}>
        <div className="wl-form">
          {!row && (
            <div className="wide" style={{ display: 'grid', gap: 6 }}>
              <strong>Give to<span className="required-mark">*</span> <small className="section-hint">{to.length ? `${to.length} picked` : 'one person or several'}</small></strong>
              <input placeholder="Find a person or branch…" value={find} onChange={(e) => setFind(e.target.value)} />
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 4, maxHeight: 180, overflowY: 'auto', border: '1px solid #e2e8f0', borderRadius: 10, padding: 8 }}>
                {shown.map((p) => <label key={p.id} className="checkbox-row" style={{ whiteSpace: 'normal' }}><input type="checkbox" checked={to.includes(p.id)} onChange={(e) => pick(p.id, e.target.checked)} /> <span>{p.name}{p.branch ? <small> · {p.branch}</small> : null}</span></label>)}
                {!shown.length && <span className="section-hint">Nobody found.</span>}
              </div>
              {to.length > 1 && (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <label className={mode === 'each' ? 'button primary' : 'filter-button'} style={{ gap: 6, cursor: 'pointer' }}><input type="radio" name="mode" checked={mode === 'each'} onChange={() => setMode('each')} /> Each their own task ({to.length} tasks)</label>
                  <label className={mode === 'team' ? 'button primary' : 'filter-button'} style={{ gap: 6, cursor: 'pointer' }}><input type="radio" name="mode" checked={mode === 'team'} onChange={() => setMode('team')} /> One task for the team (done together)</label>
                </div>
              )}
            </div>
          )}
          <label className="wide">Title<span className="required-mark">*</span><input required minLength={2} maxLength={200} value={f.title} placeholder="e.g. Add two pages to the course notes" onChange={(e) => setF({ ...f, title: e.target.value })} /></label>
          <div className="wide" style={{ display: 'grid', gap: 4 }}><span>Details</span>
            <RichTextEditor value={f.details} onChange={(v) => setF({ ...f, details: v })} placeholder="What exactly, how, anything they should know. Bold, italic and lists with the buttons." /></div>
          <label>Type<select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as TaskKind })}><option value="once">One time (a due date)</option><option value="daily">Daily (an update every working day)</option></select></label>
          {f.kind === 'once'
            ? <label>Due date<DateInput type="date" value={f.dueOn} min={row ? undefined : today} onChange={(e) => setF({ ...f, dueOn: e.target.value })} /></label>
            : <label>Every day until<DateInput type="date" value={f.untilOn} min={today} onChange={(e) => setF({ ...f, untilOn: e.target.value })} /><small className="section-hint">Empty: until the task is closed</small></label>}
          <label>Priority<select value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value as TaskPriority })}>{(Object.keys(PRIORITY_LABEL) as TaskPriority[]).map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}</select></label>
          <label>Link<input type="url" maxLength={1000} value={f.link} placeholder="https://…" onChange={(e) => setF({ ...f, link: e.target.value })} /></label>
          <div className="wide" style={{ display: 'grid', gap: 6 }}><span style={{ display: 'flex', alignItems: 'center', gap: 6 }}><Mic size={14} style={{ flex: 'none' }} /> Voice note</span>
            <span className="section-hint" style={{ margin: 0, fontSize: 12.5 }}>Say the task instead of typing it (up to 5 minutes). {row ? 'It is added to the task.' : 'Everyone given the task hears it.'}</span>
            <VoiceRecorder keep onSend={setVoice} onClear={() => setVoice(null)} label="Record voice note" /></div>
          <label className="wide">Files (PDF, pictures or audio, 5 MB each)<input type="file" multiple accept="application/pdf,image/jpeg,image/png,image/webp,audio/*" onChange={(e) => setFiles([...(e.target.files ?? [])])} />
            {files.length > 0 && <small className="section-hint">{files.map((x) => x.name).join(', ')}</small>}</label>
          {f.kind === 'daily' && <p className="section-hint wide" style={{ margin: 0 }}>Every working day (not the weekly off or a holiday) the person writes the day’s update on the task (e.g. “added two pages”); without today’s update the task shows overdue, and missed days are counted.</p>}
        </div>
        <Err msg={err} />
        <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={pending}>{pending ? 'Saving…' : row ? 'Save' : 'Give task'}</button></div>
      </form>
    </Modal>
  )
}

const size = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)

function TaskDetail({ task: t, me, can, receivers, today, onClose, onChanged }: { task: TaskRow; me: string; can: Can; receivers: Person[]; today: string; onClose: () => void; onChanged: (m?: string) => void }) {
  const [comments, setComments] = useState<TaskComment[] | null>(null)
  const [days, setDays] = useState<TaskDay[] | null>(null)
  const [files, setFiles] = useState<TaskFile[] | null>(null)
  const [text, setText] = useState('')
  const [dayNote, setDayNote] = useState('')
  const [helpNote, setHelpNote] = useState('')
  const [asking, setAsking] = useState(false)
  const [help, setHelp] = useState<{ at: string | null; note: string | null }>({ at: t.helpAt, note: t.helpNote })
  const [err, setErr] = useState('')
  const [editing, setEditing] = useState(false)
  const [status, setStatus] = useState<TaskStatus>(t.status)
  const [pending, start] = useTransition()
  const load = () => {
    void taskCommentsAction(t.id).then((r) => (r.ok ? setComments(r.data ?? []) : setErr(r.error)))
    void taskExtrasAction(t.id).then((r) => { if (r.ok && r.data) { setDays(r.data.days); setFiles(r.data.files); setDayNote(r.data.days.find((d) => d.day === today && d.userId === me)?.note ?? '') } })
  }
  useEffect(load, [t.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const receiver = t.assignedTo === me || t.members.some((m) => m.id === me)
  const manager = t.assignedBy === me || can.anyone
  const live = status === 'open' || status === 'in_progress'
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
  const writeDay = () => start(async () => {
    setErr('')
    const r = await addTaskDayAction(t.id, dayNote)
    if (!r.ok) return setErr(r.error)
    setDays(r.data ?? []); onChanged('Today’s update saved')
  })
  const askHelp = (note: string | null) => start(async () => {
    setErr('')
    const r = await askTaskHelpAction(t.id, note)
    if (!r.ok) return setErr(r.error)
    setHelp(note === null ? { at: null, note: null } : { at: new Date().toISOString(), note }); setAsking(false); setHelpNote(''); load(); onChanged(note === null ? 'Marked helped' : 'Help asked: the person who gave the task sees it')
  })
  const sendVoice = (v: VoiceNote) => new Promise<void>((done) => start(async () => {
    setErr('')
    const e = await uploadFiles([t.id], [v])
    if (e) setErr(e)
    load(); onChanged(e ? undefined : 'Voice note sent'); done()
  }))
  const voices = (files ?? []).filter(isVoice)
  // the conversation: comments and voice notes, oldest first
  const talk = [...(comments ?? []).map((c) => ({ at: c.createdAt, c, v: null as TaskFile | null })), ...voices.map((v) => ({ at: v.createdAt, c: null as TaskComment | null, v }))].sort((a, b) => a.at.localeCompare(b.at))
  const attach = (list: FileList | null) => start(async () => {
    if (!list?.length) return
    setErr('')
    const e = await uploadFiles([t.id], [...list])
    if (e) setErr(e)
    load(); onChanged()
  })
  if (editing) return <TaskForm row={t} receivers={receivers} today={today} onClose={() => setEditing(false)} onDone={(m) => { setEditing(false); onClose(); onChanged(m) }} />
  return (
    <Modal title={t.title} onClose={onClose} wide>
      <div style={{ display: 'grid', gap: 12 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, fontSize: 13.5 }}>
          <span>Given by <strong>{t.assignedByName}</strong> to <strong>{t.assignedToName}</strong>{t.team && t.members.length > 0 && <> and the team: <strong>{t.members.map((m) => m.name).join(', ')}</strong></>}</span>
          <span>{t.kind === 'daily' ? <>Daily{t.untilOn ? <> until <strong>{fmt(t.untilOn)}</strong></> : ''}</> : <>Due <strong className={t.overdue ? 'text-red' : ''}>{t.dueOn ? fmt(t.dueOn) : 'no date'}</strong></>}</span>
          <span>Priority <strong>{PRIORITY_LABEL[t.priority]}</strong></span>
          <span>Status <strong className={STATUS_CLASS[status]}>{STATUS_LABEL[status]}</strong></span>
        </div>
        {help.at && (
          <div className="panel" style={{ padding: 12, border: '2px solid #fca5a5', background: '#fef2f2', display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <LifeBuoy size={18} className="text-red" /><div style={{ flex: '1 1 240px' }}><strong className="text-red">Help asked</strong>{t.helpByName ? ` by ${t.helpByName}` : ''} · {when(help.at)}<div>{help.note}</div></div>
            {manager && <button type="button" className="button primary" disabled={pending} onClick={() => askHelp(null)}>Mark helped</button>}
          </div>
        )}
        {t.details && <div style={{ background: '#f8fafc', borderRadius: 10, padding: '8px 12px' }}><RichText text={t.details} /></div>}
        {t.link && <a href={t.link} target="_blank" rel="noreferrer noopener" style={{ display: 'inline-flex', gap: 6, alignItems: 'center', wordBreak: 'break-all' }}><Link2 size={15} /> {t.link}</a>}
        <div>
          <h3 style={{ fontSize: 14, margin: '6px 0', display: 'flex', gap: 6, alignItems: 'center' }}><Paperclip size={14} /> Files</h3>
          {files === null ? <p className="section-hint">Loading…</p> : !files.filter((x) => !isVoice(x)).length ? <p className="section-hint" style={{ margin: 0 }}>No files.{voices.length ? ` ${voices.length} voice note${voices.length === 1 ? '' : 's'} in the conversation below.` : ''}</p> : (
            <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 4 }}>
              {files.filter((x) => !isVoice(x)).map((x) => <li key={x.id}><a href={`/task-files/${x.id}`} target="_blank" rel="noreferrer" style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><FileText size={14} /> {x.fileName}</a> <small className="section-hint">{size(x.sizeBytes)} · {x.by} · {when(x.createdAt)}</small></li>)}
            </ul>
          )}
          {(receiver || manager) && live && <label className="filter-button" style={{ marginTop: 6, cursor: 'pointer' }}><Paperclip size={14} /> Attach PDF / picture / audio<input type="file" multiple hidden accept="application/pdf,image/jpeg,image/png,image/webp,audio/*" onChange={(e) => attach(e.target.files)} /></label>}
        </div>
        {t.kind === 'daily' && (
          <div>
            <h3 style={{ fontSize: 14, margin: '6px 0', display: 'flex', gap: 6, alignItems: 'center' }}><CalendarClock size={14} /> Daily updates{t.missedDays ? <span className="text-red" style={{ fontWeight: 400 }}> · missed {t.missedDays} working day{t.missedDays === 1 ? '' : 's'} (last 30)</span> : null}</h3>
            {receiver && live && (
              <form style={{ display: 'flex', gap: 8, marginBottom: 8 }} onSubmit={(e) => { e.preventDefault(); if (dayNote.trim()) writeDay() }}>
                <input style={{ flex: 1 }} value={dayNote} maxLength={2000} placeholder="Today’s update, e.g. added two pages" onChange={(e) => setDayNote(e.target.value)} />
                <button className="button primary" disabled={pending || !dayNote.trim()}>{days?.some((d) => d.day === today && d.userId === me) ? 'Update today' : 'Save today'}</button>
              </form>
            )}
            {days === null ? <p className="section-hint">Loading…</p> : !days.length ? <p className="section-hint" style={{ margin: 0 }}>No updates yet.</p> : (
              <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 4, maxHeight: 200, overflowY: 'auto' }}>
                {days.map((d) => <li key={`${d.day}-${d.userId}`} style={{ fontSize: 13.5 }}><strong>{fmt(d.day)}</strong>{t.team ? ` · ${d.name}` : ''}: {d.note}</li>)}
              </ul>
            )}
          </div>
        )}
        <div className="row-actions">
          {receiver && status === 'open' && t.kind !== 'daily' && <button type="button" className="filter-button" disabled={pending} onClick={() => move('in_progress')}><CircleDot size={14} /> Start</button>}
          {receiver && live && <button type="button" className="button primary" disabled={pending} onClick={() => move('done')}><CheckCircle2 size={14} /> {t.kind === 'daily' ? 'Finish the daily task' : 'Mark done'}</button>}
          {receiver && live && !help.at && <button type="button" className="filter-button" disabled={pending} onClick={() => setAsking(true)}><LifeBuoy size={14} /> Need help</button>}
          {(receiver || manager) && status === 'done' && <button type="button" className="filter-button" disabled={pending} onClick={() => move('open')}><RotateCcw size={14} /> Reopen</button>}
          {manager && status === 'cancelled' && <button type="button" className="filter-button" disabled={pending} onClick={() => move('open')}><RotateCcw size={14} /> Reopen</button>}
          {manager && live && <button type="button" className="filter-button" disabled={pending} onClick={() => move('cancelled')}><XCircle size={14} /> Cancel task</button>}
          {manager && <button type="button" className="filter-button" onClick={() => setEditing(true)}><Pencil size={14} /> Edit</button>}
        </div>
        {asking && (
          <form className="panel" style={{ padding: 12, display: 'grid', gap: 8 }} onSubmit={(e) => { e.preventDefault(); askHelp(helpNote) }}>
            <strong>Ask {t.assignedByName} for help</strong>
            <textarea rows={3} maxLength={1000} value={helpNote} placeholder="What do you need?" onChange={(e) => setHelpNote(e.target.value)} />
            <div className="row-actions"><button type="button" className="button secondary" onClick={() => setAsking(false)}>Cancel</button><button className="button primary" disabled={pending || helpNote.trim().length < 3}>Ask for help</button></div>
          </form>
        )}
        <div>
          <h3 style={{ fontSize: 14, margin: '6px 0' }}>Comments &amp; voice notes</h3>
          {comments === null || files === null ? <p className="section-hint">Loading…</p> : !talk.length ? <p className="section-hint" style={{ margin: 0 }}>No comments yet.</p> : (
            <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 8, maxHeight: 320, overflowY: 'auto' }}>
              {talk.map(({ c, v }) => c ? <li key={c.id} style={{ background: c.userId === me ? 'rgba(59,130,246,0.07)' : 'rgba(148,163,184,0.12)', borderRadius: 8, padding: '8px 10px' }}>
                <div style={{ fontSize: 12, color: '#64748b' }}><strong style={{ color: 'inherit' }}>{c.name}</strong> · {when(c.createdAt)}</div>
                <div style={{ whiteSpace: 'pre-wrap', fontSize: 13.5 }}>{c.body}</div>
              </li> : v ? <li key={v.id} style={{ background: 'rgba(139,92,246,0.08)', borderRadius: 8, padding: '8px 10px' }}>
                <div style={{ fontSize: 12, color: '#64748b' }}><Mic size={12} style={{ verticalAlign: -2 }} /> <strong style={{ color: 'inherit' }}>{v.by}</strong> · voice note{v.voiceSecs != null ? ` (${voiceLength(v.voiceSecs)})` : ''} · {when(v.createdAt)}</div>
                <VoicePlayer id={v.id} secs={v.voiceSecs} />
              </li> : null)}
            </ul>
          )}
          <form style={{ display: 'flex', gap: 8, marginTop: 10 }} onSubmit={(e) => { e.preventDefault(); if (text.trim()) comment() }}>
            <input style={{ flex: 1 }} value={text} maxLength={4000} placeholder="Write a comment…" onChange={(e) => setText(e.target.value)} />
            <button className="button primary" disabled={pending || !text.trim()}>Send</button>
          </form>
          <div style={{ marginTop: 8 }}><VoiceRecorder busy={pending} onSend={sendVoice} label="Record a voice note" /></div>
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
                  <td><button type="button" className="link-button" style={{ textAlign: 'left', fontWeight: 600 }} onClick={() => setOpen(t)}>{t.title}</button>{t.kind === 'daily' && <small className={t.todayDone ? 'text-green' : 'text-red'}>Daily · {t.todayDone ? 'today written' : 'write today’s update'}</small>}</td>
                  <td>{t.assignedByName}</td>
                  <td>{t.dueOn ? <span className={t.overdue ? 'text-red' : ''}>{fmt(t.dueOn)}</span> : '—'}</td>
                  <td><span className={t.priority === 'urgent' || t.priority === 'high' ? 'text-red' : ''}>{PRIORITY_LABEL[t.priority]}</span></td>
                  <td><strong className={STATUS_CLASS[t.status]}>{STATUS_LABEL[t.status]}</strong></td>
                  <td><div className="row-actions" style={{ justifyContent: 'flex-end' }}>
                    {t.status === 'open' && <QuickStatus id={t.id} to="in_progress" label="Start" onDone={() => router.refresh()} />}
                    {t.kind === 'daily' ? <button type="button" className="filter-button" onClick={() => setOpen(t)}>Today’s update</button> : <QuickStatus id={t.id} to="done" label="Done" onDone={() => { notify('Task marked done'); router.refresh() }} />}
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
