'use client'
// My Classes: the trainer's own panel. Pick a batch, then: Today's class (who is present and which syllabus topics
// were taught, in one save), Syllabus (what is covered and when), Tests (title, date, total marks, then each
// student's marks and a photo of the answer sheet), Notes (links / files for the batch's students and other
// trainers), Calendar (every class held) and Students (attendance and average score). Today also takes a student's
// leave (L), and, with their ticks, a holiday with a remark (no class: not counted in attendance) and a stand-in
// trainer for a day the batch's trainer is away (the stand-in then sees the class in their My Classes).
import { useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowLeftRight, Award, Clock, BookOpen, Camera, CalendarDays, CalendarOff, CalendarRange, Check, ChevronLeft, ChevronRight, ClipboardCheck, ExternalLink, FileText, Link2, NotebookPen, Lock, Pencil, Plus, Repeat, UserCheck, UserX, Users } from 'lucide-react'
import {
  batchTeachingAction, createTestAction, deleteNoteAction, deleteTestAction, deleteTestFileAction, listNotesAction, loadRosterAction, saveClassAction, saveTestMarksAction,
  approveCapstoneAction, batchStudentSyllabusAction, setModuleCoveredAction, setStudentTopicsAction, setTopicCoveredAction, teachingCalendarAction,
  setTopicsCoveredAction, setStudentsTopicsAction, setClassHolidayAction, removeClassHolidayAction, standInTrainersAction, setStandInAction,
  askClassTimeAction, askCourseCompleteAction, askTrainerChangeAction,
} from '@/app/actions'
import { classWindowText } from '@/lib/class-time'
import { BulkAttendance } from '@/components/bulk-attendance'
import { BatchBrowser, ClassTimeCell, TodayBadge, daysText, timeText, type BrowsableBatch } from '@/components/batch-browser'
import { DeleteButton } from '@/components/delete-button'
import { Err, Modal } from '@/components/modal'
import { useNotify } from '@/components/panel-shell'
import { WEEKDAYS } from '@/components/timetable'
import type { RosterRow } from '@/modules/academics/service'
import type { ClassDayInfo, HolidayScope } from '@/modules/academics/class-days'
import type { BatchTopic, CalendarDay, NoteRow, StudentSyllabus, TestRow } from '@/modules/teaching/service'

type Batch = BrowsableBatch & { id: string; name: string; course: string | null; department: string; members: number; timing: string | null; otherBranch: string | null; trainer?: string | null
  /** a class of another trainer this person takes (stand-in): those days */
  standIn?: string[]
  /** an online batch (virtual classroom, cross-branch) */
  isOnline?: boolean }
/** the ticks for a day's exceptions: Attendance → Holidays / Stand-in trainer; head office may set a holiday for every branch */
export type DayPowers = { holiday: boolean; standIn: boolean; everyBranch: boolean }
type Mark = 'P' | 'A' | 'L'
type Teaching = { courseId: string | null; syllabusFile: string | null; topics: BatchTopic[]; tests: TestRow[] }
const TABS = [['today', "Today's class", ClipboardCheck], ['syllabus', 'Syllabus', BookOpen], ['tests', 'Tests & marks', NotebookPen], ['notes', 'Notes', FileText], ['calendar', 'Calendar', CalendarDays], ['students', 'Students', Users]] as const
type Tab = (typeof TABS)[number][0]
/** Uploads files to a test, one by one; returns the first problem, if any. */
async function uploadTestFiles(testId: string, files: File[]): Promise<string | null> {
  for (const f of files) {
    const fd = new FormData(); fd.set('what', 'testfile'); fd.set('testId', testId); fd.set('file', f)
    const r = await fetch('/api/teaching', { method: 'POST', body: fd }).then((x) => x.json()).catch(() => ({ ok: false, error: 'Upload failed' }))
    if (!r.ok) return `${f.name}: ${r.error}`
  }
  return null
}
const todayIso = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10)
const fmt = (d: string) => new Date(d.length > 10 ? d : `${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })

/** manage: Class Management (other trainers' batches) instead of My Classes (one's own). */
export function TrainerPanel({ batches, name, manage = false, powers = { holiday: false, standIn: false, everyBranch: false }, start }: { batches: Batch[]; name: string; manage?: boolean; powers?: DayPowers
  /** opened from the dashboard: this batch, on this tab, on this day (?batch=&tab=&day=) */
  start?: { batch?: string; tab?: string; day?: string } }) {
  const startBatch = start?.batch && batches.some((b) => b.id === start.batch) ? start.batch : null
  const startDay = startBatch && start?.day && /^\d{4}-\d{2}-\d{2}$/.test(start.day) && start.day <= todayIso() ? start.day : undefined
  // Class Management: nothing picked until a batch is clicked (its details open under the list)
  const [batchId, setBatchId] = useState(startBatch ?? (manage ? '' : batches[0]?.id ?? ''))
  const detailRef = useRef<HTMLDivElement>(null)
  const pickManaged = (id: string) => { setBatchId(id === batchId ? '' : id); setTab('today'); setTimeout(() => detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50) }
  const [tab, setTab] = useState<Tab>(startBatch && TABS.some(([k]) => k === start?.tab) ? (start!.tab as Tab) : 'today')
  // a student picked on the Students tab: their own syllabus opens
  const [focus, setFocus] = useState<string | null>(null)
  const pickMine = (id: string) => { setBatchId(id); setFocus(null); setTab('students'); setTimeout(() => detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50) }
  const [t, setT] = useState<Teaching | null>(null)
  const [roster, setRoster] = useState<RosterRow[]>([])
  const notify = useNotify()
  const batch = batches.find((b) => b.id === batchId)
  // a class taken in place of its trainer: only that day (the latest one up to today); a day ahead waits
  const standDay = batch?.standIn ? [...batch.standIn].reverse().find((d) => d <= todayIso()) ?? null : null
  const waiting = !!batch?.standIn && !standDay
  const reload = async () => {
    if (!batchId || waiting) return
    const [a, r] = await Promise.all([batchTeachingAction(batchId, standDay), loadRosterAction(batchId, standDay ?? todayIso())])
    if (a.ok) setT(a.data!); else notify(a.error)
    if (r.ok) setRoster(r.data!.rows)
  }
  useEffect(() => { setT(null); if (batch?.standIn) setTab('today'); void reload() }, [batchId]) // eslint-disable-line react-hooks/exhaustive-deps
  // opened on a batch from the dashboard: bring its details into view
  useEffect(() => { if (startBatch) setTimeout(() => detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 300) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const covered = t?.topics.filter((x) => x.coveredOn).length ?? 0

  return (
    <section className="page-container tp">
      <div className="page-heading"><div><p className="eyebrow">Teaching / {manage ? 'Class Management' : 'My Classes'}</p><h1>{manage ? 'Class Management' : 'My Classes'}</h1>
        <p className="subheading">{manage ? 'The batches other trainers teach: see their attendance and syllabus (marked by the trainer), tests and marks, notes and capstone projects. Your own batches are in My Classes.' : <>Hello {name.split(' ')[0]}: the batches you teach. Mark today&apos;s class, tick the syllabus, give marks and share notes.</>}</p></div></div>
      {!batches.length ? (manage ? <p className="section-hint">No batch of another trainer to look after yet.</p> : <NoBatch />) : (
        <>
          {manage ? <BatchBrowser batches={batches} picked={batchId || null} onPick={pickManaged} storageKey="class-management-view" />
            : batches.length > 1 || batches.some((b) => b.standIn) ? <>
              {batches.some((b) => b.standIn) && <p className="tp-note-line">Stand-in classes: {batches.filter((b) => b.standIn).map((b) => `${b.name} (${b.standIn!.map((d) => fmt(d)).join(', ')})`).join(' · ')}</p>}
              <BatchBrowser batches={batches} picked={batchId || null} onPick={pickMine} showTrainer={false} storageKey="my-classes-view" />
            </> : <div className="tp-batches">
            {(() => {
              const hasOnline = batches.some((b) => b.isOnline)
              const hasOffline = batches.some((b) => !b.isOnline)
              const showSections = hasOnline && hasOffline
              const renderBatch = (b: Batch) => (
                <button key={b.id} type="button" className={`tp-batch${b.id === batchId ? ' on' : ''}`} onClick={() => setBatchId(b.id)}>
                  <strong>{b.name}</strong><small>{b.department}</small>
                  <span>{b.members} student{b.members === 1 ? '' : 's'}{b.timing ? ` · ${b.timing}` : ''}{b.otherBranch ? ` · ${b.otherBranch}` : ''}{manage ? ` · ${b.trainer ?? 'no trainer yet'}` : ''}</span>
                  {b.standIn && <em className="tp-standin-tag"><Repeat size={11} /> Stand-in · {b.standIn.map((d) => fmt(d)).join(', ')}</em>}
                </button>
              )
              if (!showSections) return batches.map(renderBatch)
              return <>
                <div className="tp-section-label">Offline (classroom)</div>
                {batches.filter((b) => !b.isOnline).map(renderBatch)}
                <div className="tp-section-label">Online (virtual)</div>
                {batches.filter((b) => b.isOnline).map(renderBatch)}
              </>
            })()}
          </div>}
          {manage && !batch && <p className="section-hint" style={{ textAlign: 'center' }}>Click a batch to see its attendance, syllabus, tests, notes and students here.</p>}
          <div ref={detailRef} className="bb-detail">
          {batch && (
            <div className="panel tp-main">
              <div className="tp-head">
                <div><h2>{batch.name}</h2><small>{batch.department}{manage ? ` · ${batch.trainer ?? 'no trainer yet'}` : ''}{manage && (daysText(batch.days) || timeText(batch)) ? ` · ${[daysText(batch.days), timeText(batch)].filter(Boolean).join(' ')}` : ''}{t ? ` · syllabus ${covered}/${t.topics.length} topics done` : ''}</small>
                  {manage && <div style={{ marginTop: 6 }}><TodayBadge b={batch} /></div>}</div>
                {t && t.topics.length > 0 && <div className="tp-prog"><i style={{ width: `${Math.round((covered / t.topics.length) * 100)}%` }} /></div>}
              </div>
              {waiting ? <div className="tp-body"><p className="tp-note-line">You take this class in place of its trainer on {batch.standIn!.map((d) => fmt(d)).join(', ')}. It opens here on that day.</p></div> : <>
              <div className="cd-tabs" role="tablist">
                {(batch.standIn ? TABS.filter(([k]) => k === 'today') : TABS).map(([k, l, I]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}><I size={14} /> {manage && k === 'today' ? 'Attendance' : l}</button>)}
              </div>
              <div className="tp-body">
                {!t ? <p className="section-hint">Loading…</p> : (
                  <>
                    {tab === 'today' && (manage ? <DayView key={batchId} batchId={batchId} t={t} powers={powers} startDay={batchId === startBatch ? startDay : undefined} onChanged={(m) => { notify(m); void reload() }} /> : <TodayTab batchId={batchId} t={t} powers={powers} standDay={standDay} startDay={batchId === startBatch ? startDay : undefined} onSaved={(m) => { notify(m); void reload() }} />)}
                    {tab === 'syllabus' && (manage ? <SyllabusView batchId={batchId} t={t} /> : <SyllabusTab key={focus ?? 'all'} batchId={batchId} t={t} focus={focus} onChanged={reload} />)}
                    {tab === 'tests' && <TestsTab batchId={batchId} t={t} roster={roster} onChanged={(m) => { if (m) notify(m); void reload() }} />}
                    {tab === 'notes' && <NotesTab batchId={batchId} batchName={batch.name} />}
                    {tab === 'calendar' && <CalendarTab />}
                    {tab === 'students' && <StudentsTab batchId={batchId} roster={roster} asks={!manage && !batch.standIn}
                      onSyllabus={(rid) => { setFocus(rid); setTab('syllabus') }} onAttendance={() => setTab('today')}
                      onChanged={(m) => { if (m) notify(m); void reload() }} />}
                  </>
                )}
              </div>
              </>}
            </div>
          )}
          </div>
        </>
      )}
    </section>
  )
}

/**
 * Class Management: a day's attendance as the trainer marked it (read only: only the trainer marks attendance). The
 * holiday and stand-in buttons stay for whoever has those ticks.
 */
function DayView({ batchId, t, powers, startDay, onChanged }: { batchId: string; t: Teaching; powers: DayPowers; startDay?: string; onChanged: (m: string) => void }) {
  const [date, setDate] = useState(startDay ?? todayIso())
  const [rows, setRows] = useState<RosterRow[] | null>(null)
  const [day, setDay] = useState<ClassDayInfo | null>(null)
  const [dayModal, setDayModal] = useState<'holiday' | 'standin' | null>(null)
  const [bump, setBump] = useState(0)
  const [error, setError] = useState('')
  useEffect(() => {
    setRows(null); setError('')
    loadRosterAction(batchId, date).then((r) => { if (!r.ok) return setError(r.error); setRows(r.data!.rows); setDay(r.data!.day) })
  }, [batchId, date, bump])
  const shift = (d: number) => { const x = new Date(`${date}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + d); const iso = x.toISOString().slice(0, 10); if (iso <= todayIso()) setDate(iso) }
  const joined = (rows ?? []).filter((r) => !r.notJoined)
  const present = joined.filter((r) => r.present === true).length
  const leave = joined.filter((r) => r.leave).length
  const absent = joined.filter((r) => r.present === false && !r.leave).length
  const notMarked = joined.filter((r) => r.present == null).length
  const pending = Math.max(0, ...joined.map((r) => r.classDays - r.markedDays))
  const topics = t.topics.filter((x) => x.days.includes(date))
  const status = (r: RosterRow): [string, string] => r.notJoined ? ['Not joined yet', 'slate'] : r.leave ? ['Leave', 'violet'] : r.present === true ? ['Present', 'green'] : r.present === false ? ['Absent', 'red'] : ['Not marked', 'amber']
  return (
    <div className="tp-today">
      <div className="tp-today-top">
        <div className="tp-date">
          <button type="button" className="filter-button icon-only" onClick={() => shift(-1)} aria-label="Day before"><ChevronLeft size={15} /></button>
          <input type="date" value={date} max={todayIso()} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="Class date" />
          <button type="button" className="filter-button icon-only" onClick={() => shift(1)} disabled={date >= todayIso()} aria-label="Next day"><ChevronRight size={15} /></button>
          {date !== todayIso() && <button type="button" className="link-button" onClick={() => setDate(todayIso())}>Today</button>}
        </div>
        <div className="row-actions">
          {powers.holiday && !day?.holiday && <button type="button" className="filter-button" onClick={() => setDayModal('holiday')}><CalendarOff size={14} /> Holiday</button>}
          {powers.standIn && !day?.holiday && <button type="button" className="filter-button" onClick={() => setDayModal('standin')}><UserCheck size={14} /> Stand-in trainer</button>}
        </div>
      </div>
      <p className="section-hint" style={{ margin: '0 0 10px', display: 'flex', alignItems: 'center', gap: 6 }}><Lock size={12} /> Attendance and the syllabus are marked by the batch’s trainer only; here you see what they marked.</p>
      {error && <p className="text-red">{error}</p>}
      {day?.holiday ? <p className="tp-note-line">Holiday: {day.holiday.remark}. No class this day.</p> : <>
        {day?.standIn && <p className="tp-note-line">Taken by {day.standIn.name} in place of the trainer{day.standIn.note ? ` — ${day.standIn.note}` : ''}.</p>}
        <div className="table-summary" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))' }}>
          <div><strong className="text-green">{present}</strong><span>Present</span></div>
          <div><strong className="text-red">{absent}</strong><span>Absent</span></div>
          <div><strong>{leave}</strong><span>Leave</span></div>
          <div><strong className={notMarked ? 'text-amber' : undefined}>{notMarked}</strong><span>Not marked</span></div>
          <div><strong className={pending ? 'text-amber' : 'text-green'}>{pending}</strong><span>Class days not marked (whole course)</span></div>
        </div>
        <p className="section-hint" style={{ margin: '0 0 8px' }}>Topics taught: {topics.length ? topics.map((x) => x.title).join(' · ') : 'none recorded for this day'}</p>
        <div className="table-scroll"><table>
          <thead><tr><th>Student</th><th>{fmt(date)}</th><th>Joined the batch</th><th>Attendance (course)</th></tr></thead>
          <tbody>
            {rows === null && <tr><td colSpan={4} style={{ textAlign: 'center', padding: 20, color: '#8b98aa' }}>Loading…</td></tr>}
            {(rows ?? []).map((r) => { const [l, c] = status(r); return (
              <tr key={r.registrationId}><td><strong>{r.name}</strong><small style={{ display: 'block' }}>{r.regNo}</small></td>
                <td><span className={`status-badge status-${c}`}><span className="status-dot" />{l}</span></td>
                <td>{fmt(r.batchJoinedOn)}</td><td><AttendanceCell r={r} /></td></tr>) })}
            {rows !== null && !rows.length && <tr><td colSpan={4} style={{ textAlign: 'center', padding: 20, color: '#8b98aa' }}>No students in this batch yet.</td></tr>}
          </tbody>
        </table></div>
      </>}
      {dayModal === 'holiday' && <HolidayModal batchId={batchId} day={date} everyBranch={powers.everyBranch} onClose={() => setDayModal(null)} onDone={(m) => { setDayModal(null); setBump((n) => n + 1); onChanged(m) }} />}
      {dayModal === 'standin' && <StandInModal batchId={batchId} day={date} current={day?.standIn ?? null} onClose={() => setDayModal(null)} onDone={(m) => { setDayModal(null); setBump((n) => n + 1); onChanged(m) }} />}
    </div>
  )
}

/** Class Management: the syllabus as the trainer ticked it, for the batch and for each student (read only). */
function SyllabusView({ batchId, t }: { batchId: string; t: Teaching }) {
  const [list, setList] = useState<StudentSyllabus[] | null>(null)
  useEffect(() => { batchStudentSyllabusAction(batchId).then((r) => setList(r.ok ? r.data ?? [] : [])) }, [batchId])
  if (!t.topics.length) return <p className="section-hint">The students&apos; courses have no syllabus yet (Courses → Syllabus).</p>
  const done = t.topics.filter((x) => x.coveredOn).length, complete = t.topics.filter((x) => x.locked).length
  return (
    <div className="tp-syl">
      <p className="section-hint" style={{ margin: '0 0 8px', display: 'flex', alignItems: 'center', gap: 6 }}><Lock size={12} /> Each student follows their own course. Ticked by the trainers only (earlier trainers’ ticks stay). {done} of {t.topics.length} topics taught to everyone · {complete} complete (confirmed by students too).</p>
      {t.syllabusFile && t.courseId && <a className="filter-button" href={`/api/syllabus/${t.courseId}`} style={{ marginBottom: 10 }}><FileText size={14} /> {t.syllabusFile}</a>}
      {list && list.length > 0 && <div className="table-scroll" style={{ marginBottom: 14 }}><table>
        <thead><tr><th>Student</th><th>Course</th><th>Taught</th><th>Complete</th></tr></thead>
        <tbody>{list.map((x) => { const pct = x.topics.length ? Math.round((100 * x.done) / x.topics.length) : 0; return (
          <tr key={x.registrationId}><td><strong>{x.name}</strong><small style={{ display: 'block' }}>{x.regNo}</small></td><td>{x.course ?? '—'}</td>
            <td><strong className={pct >= 75 ? 'text-green' : pct >= 40 ? 'text-amber' : 'text-red'}>{pct}%</strong><small style={{ display: 'block' }}>{x.done} / {x.topics.length}</small></td><td>{x.complete}</td></tr>) })}</tbody>
      </table></div>}
      {t.topics.map((x, i) => {
        const first = i === 0 || t.topics[i - 1].module !== x.module
        return (
          <div key={x.id}>
            {first && x.module && <h4>{x.module}</h4>}
            <div className={`tp-syl-row${x.coveredOn ? ' done' : ''}`}>
              <button type="button" disabled aria-label={x.locked ? 'Complete' : x.coveredOn ? 'Taught' : 'Not yet'}>{x.locked ? <Lock size={12} /> : x.coveredOn ? <Check size={13} /> : i + 1}</button>
              <span>{x.title}</span>
              <small>{x.coveredOn ? `Taught to all ${fmt(x.coveredOn)}` : `Taught ${x.taught}/${x.members}`} · Students done: {x.confirmed}/{x.members}{x.locked ? ' · Complete' : ''}</small>
            </div>
          </div>
        )
      })}
    </div>
  )
}

/** "Everyone present" is the start: the trainer taps only who is absent. A student who joined after the day is left out. */
function TodayTab({ batchId, t, powers, standDay, startDay, onSaved }: { batchId: string; t: Teaching; powers: DayPowers; standDay: string | null; startDay?: string; onSaved: (m: string) => void }) {
  const [many, setMany] = useState(false)
  // a stand-in marks only the day they take the class
  if (standDay) return <OneDay batchId={batchId} t={t} powers={powers} fixedDay={standDay} onSaved={onSaved} />
  return (
    <>
      <div className="tp-syl-mode" style={{ marginBottom: 10 }}>
        <div className="seg tp-seg" role="radiogroup" aria-label="Mark attendance for">
          <button type="button" role="radio" aria-checked={!many} className={!many ? 'on' : ''} onClick={() => setMany(false)}><CalendarDays size={13} /> One day</button>
          <button type="button" role="radio" aria-checked={many} className={many ? 'on' : ''} onClick={() => setMany(true)}><CalendarRange size={13} /> Many days (bulk)</button>
        </div>
        <small>{many ? 'A grid of students × days: mark a whole week or month at once.' : 'Today’s (or one day’s) class: attendance and the topic taught.'}</small>
      </div>
      {many ? <BulkAttendance batchId={batchId} onSaved={onSaved} /> : <OneDay batchId={batchId} t={t} powers={powers} startDay={startDay} onSaved={onSaved} />}
    </>
  )
}

function OneDay({ batchId, t, powers, fixedDay, startDay, onSaved }: { batchId: string; t: Teaching; powers: DayPowers; fixedDay?: string; startDay?: string; onSaved: (m: string) => void }) {
  const [date, setDate] = useState(fixedDay ?? startDay ?? todayIso())
  const [rows, setRows] = useState<RosterRow[] | null>(null)
  const [day, setDay] = useState<ClassDayInfo | null>(null)
  const [dayModal, setDayModal] = useState<'holiday' | 'standin' | null>(null)
  const [bump, setBump] = useState(0)
  const [marks, setMarks] = useState<Record<string, Mark>>({})
  const [picked, setPicked] = useState<string[]>([])
  const [extra, setExtra] = useState('')
  const [some, setSome] = useState(false) // the topics were taught only to some students
  const [taughtTo, setTaughtTo] = useState<string[]>([])
  const [q, setQ] = useState('')
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  useEffect(() => {
    setRows(null); setError('')
    loadRosterAction(batchId, date).then((r) => {
      if (!r.ok) return setError(r.error)
      setRows(r.data!.rows)
      setDay(r.data!.day)
      setMarks(Object.fromEntries(r.data!.rows.map((x) => [x.registrationId, x.leave ? 'L' : x.present === false ? 'A' : 'P'])))
      setTaughtTo(r.data!.rows.filter((x) => !x.notJoined).map((x) => x.registrationId))
    })
    setPicked(t.topics.filter((x) => x.days.includes(date)).map((x) => x.id))
  }, [batchId, date, t, bump])
  const next = t.topics.filter((x) => !x.coveredOn || x.days.includes(date))
  const joined = (rows ?? []).filter((r) => !r.notJoined)
  const later = (rows ?? []).filter((r) => r.notJoined)
  const present = joined.filter((r) => marks[r.registrationId] === 'P').length
  const leave = joined.filter((r) => marks[r.registrationId] === 'L').length
  const absent = joined.length - present - leave
  const holiday = day?.holiday ?? null
  const saved = joined.some((r) => r.present != null)
  const shown = q.trim() ? joined.filter((r) => `${r.name} ${r.regNo}`.toLowerCase().includes(q.trim().toLowerCase())) : joined
  const setAll = (v: Mark) => setMarks(Object.fromEntries(joined.map((x) => [x.registrationId, v])))
  const mark = (id: string, v: Mark) => setMarks((m) => ({ ...m, [id]: v }))
  const shift = (d: number) => { const x = new Date(`${date}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + d); const iso = x.toISOString().slice(0, 10); if (iso <= todayIso()) setDate(iso) }
  const dayChanged = (m: string) => { setDayModal(null); setBump((n) => n + 1); onSaved(m) }
  const save = () => start(async () => {
    setError('')
    if (some && picked.length && !taughtTo.length) return setError('Pick the students the topic was taught to')
    const r = await saveClassAction(batchId, date, joined.map((x) => ({ registrationId: x.registrationId, present: (marks[x.registrationId] ?? 'P') === 'P', leave: marks[x.registrationId] === 'L' })), picked, extra || null, some ? taughtTo : null)
    if (!r.ok) return setError(r.error)
    onSaved(`Class of ${fmt(date)} saved: ${present} present, ${absent} absent${leave ? `, ${leave} on leave` : ''}${picked.length ? `, ${picked.length} topic${picked.length === 1 ? '' : 's'} ticked${some ? ` for ${taughtTo.length} student${taughtTo.length === 1 ? '' : 's'}` : ''}` : ''}`)
  })
  const initials = (n: string) => n.split(' ').map((w) => w[0]).slice(0, 2).join('')
  return (
    <div className="tp-today">
      <div className="tp-today-top">
        {fixedDay ? <div className="tp-date"><strong>{fmt(fixedDay)}</strong><small className="section-hint">you take this class in place of its trainer</small></div> : (
        <div className="tp-date">
          <button type="button" className="filter-button icon-only" onClick={() => shift(-1)} aria-label="Day before"><ChevronLeft size={15} /></button>
          <input type="date" value={date} max={todayIso()} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="Class date" />
          <button type="button" className="filter-button icon-only" onClick={() => shift(1)} disabled={date >= todayIso()} aria-label="Next day"><ChevronRight size={15} /></button>
          {date !== todayIso() && <button type="button" className="link-button" onClick={() => setDate(todayIso())}>Today</button>}
        </div>)}
        <div className="tp-tally">
          <span className="p"><strong>{present}</strong> present</span>
          <span className="a"><strong>{absent}</strong> absent</span>
          {leave > 0 && <span className="l"><strong>{leave}</strong> on leave</span>}
          {later.length > 0 && <span className="n"><strong>{later.length}</strong> not joined yet</span>}
        </div>
      </div>
      {(day?.standIn || (!fixedDay && (powers.holiday || powers.standIn))) && (
        <div className="tp-dayline">
          {day?.standIn ? <span><Repeat size={13} /> Taken by <strong>{day.standIn.name}</strong> (stand-in){day.standIn.note ? `: ${day.standIn.note}` : ''}</span> : <span className="section-hint">The batch’s own trainer takes this class.</span>}
          {!fixedDay && <span className="row-actions">
            {powers.standIn && !holiday && <button type="button" className="filter-button" onClick={() => setDayModal('standin')}><Repeat size={13} /> {day?.standIn ? 'Change stand-in' : 'Trainer away? Stand-in'}</button>}
            {powers.holiday && !holiday && <button type="button" className="filter-button" onClick={() => setDayModal('holiday')}><CalendarOff size={13} /> Holiday…</button>}
          </span>}
        </div>
      )}
      {dayModal === 'holiday' && <HolidayModal batchId={batchId} day={date} everyBranch={powers.everyBranch} onClose={() => setDayModal(null)} onDone={dayChanged} />}
      {dayModal === 'standin' && <StandInModal batchId={batchId} day={date} current={day?.standIn ?? null} onClose={() => setDayModal(null)} onDone={dayChanged} />}
      {holiday ? (
        <div className="tp-holiday">
          <CalendarOff size={22} />
          <div><strong>{fmt(date)} is a holiday</strong><span>{holiday.remark}{holiday.scope === 'branch' ? ' · the whole branch' : holiday.scope === 'all' ? ' · every branch' : ' · this batch'}</span>
            <small>No class: it is not counted in anyone’s attendance, and no attendance is marked on it.</small></div>
          {powers.holiday && holiday.id && (holiday.scope !== 'all' || powers.everyBranch) && (
            <DeleteButton word="Not a holiday" label what={`the holiday of ${fmt(date)}`} text="The day becomes a class day again: attendance can be marked on it and it counts again." done="Holiday taken off" run={() => removeClassHolidayAction(holiday.id)} onDone={() => dayChanged(`${fmt(date)} is a class day again`)} />
          )}
        </div>
      ) : <>
      {saved && <p className="tp-note-line">Attendance of {fmt(date)} is already saved: change it below and save again.</p>}
      <div className="tp-cols">
        <div className="tp-att">
          <div className="tp-att-head">
            <h3>Attendance</h3>
            <div className="tp-att-all">
              <button type="button" className="filter-button" onClick={() => setAll('P')} disabled={!joined.length}><UserCheck size={14} /> All present</button>
              <button type="button" className="filter-button" onClick={() => setAll('A')} disabled={!joined.length}><UserX size={14} /> All absent</button>
            </div>
          </div>
          <p className="section-hint tp-hint">Everyone starts as present: tap a student (or A) to mark them absent, or L for leave (an informed leave: the day is not held against them). Attendance counts from each student&apos;s joining date.</p>
          {joined.length > 8 && <input className="tp-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a student…" aria-label="Find a student" />}
          {!rows ? <p className="section-hint">Loading…</p> : !rows.length ? <p className="section-hint">No students in this batch yet.</p> : (
            <div className="tp-roll">
              {shown.map((r) => {
                const v = marks[r.registrationId] ?? 'P'
                const on = v === 'P'
                return (
                  <div key={r.registrationId} className={`tp-roll-row ${v === 'P' ? 'p' : v === 'L' ? 'l' : 'a'}`}>
                    <button type="button" className="tp-roll-who" onClick={() => mark(r.registrationId, on ? 'A' : 'P')} aria-label={`${r.name}: ${on ? 'present, tap for absent' : v === 'L' ? 'on leave, tap for present' : 'absent, tap for present'}`}>
                      <span className="tp-init">{initials(r.name)}</span>
                      <span><strong>{r.name}</strong><small>{r.regNo} · {r.pct}%{r.course ? ` · ${r.course}` : ''}</small></span>
                    </button>
                    <div className="tp-pa" role="group" aria-label={`Attendance of ${r.name}`}>
                      <button type="button" className={v === 'P' ? 'on p' : ''} aria-pressed={v === 'P'} onClick={() => mark(r.registrationId, 'P')}>P</button>
                      <button type="button" className={v === 'A' ? 'on a' : ''} aria-pressed={v === 'A'} onClick={() => mark(r.registrationId, 'A')}>A</button>
                      <button type="button" className={v === 'L' ? 'on l' : ''} aria-pressed={v === 'L'} onClick={() => mark(r.registrationId, 'L')} title="On leave: the day is not held against them">L</button>
                    </div>
                  </div>
                )
              })}
              {q && !shown.length && <p className="section-hint">No student matches “{q}”.</p>}
              {later.map((r) => (
                <div key={r.registrationId} className="tp-roll-row n" title="Attendance counts from the joining date">
                  <div className="tp-roll-who"><span className="tp-init">{initials(r.name)}</span>
                    <span><strong>{r.name}</strong><small>{r.regNo} · joins {fmt(r.joinedOn)}</small></span></div>
                  <em>Not joined</em>
                </div>
              ))}
            </div>
          )}
        </div>
        <div>
          <h3>Topic taught</h3>
          {!t.topics.length ? <p className="section-hint">The students&apos; courses have no syllabus yet. Type the topic below; the academic manager can add the syllabus on Courses.</p> : (
            <div className="tp-topics">
              {next.slice(0, 30).map((x) => (
                <label key={x.id} className={picked.includes(x.id) ? 'on' : ''}>
                  <input type="checkbox" checked={picked.includes(x.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, x.id] : picked.filter((p) => p !== x.id))} />
                  <span><strong>{x.title}</strong>{x.module && <small>{x.module}</small>}</span>
                </label>
              ))}
              {next.length === 0 && <p className="section-hint">Every topic of the students&apos; syllabus is done. Use Syllabus → Each student to see each one.</p>}
            </div>
          )}
          {picked.length > 0 && joined.length > 0 && (
            <div className="tp-to">
              <span>Taught to</span>
              <div className="seg tp-seg" role="radiogroup" aria-label="Taught to">
                <button type="button" role="radio" aria-checked={!some} className={!some ? 'on' : ''} onClick={() => setSome(false)}>Whole batch</button>
                <button type="button" role="radio" aria-checked={some} className={some ? 'on' : ''} onClick={() => { setSome(true); setTaughtTo(joined.filter((r) => marks[r.registrationId] === 'P').map((r) => r.registrationId)) }}>Only some students</button>
              </div>
              {some && (
                <div className="tp-to-list">
                  {joined.map((r) => (
                    <label key={r.registrationId} className={taughtTo.includes(r.registrationId) ? 'on' : ''}>
                      <input type="checkbox" checked={taughtTo.includes(r.registrationId)} onChange={(e) => setTaughtTo(e.target.checked ? [...taughtTo, r.registrationId] : taughtTo.filter((x) => x !== r.registrationId))} />{r.name}
                    </label>
                  ))}
                </div>
              )}
            </div>
          )}
          <label className="tp-extra">Anything else taught (optional)<input value={extra} maxLength={200} placeholder="e.g. revision, doubt session, quiz" onChange={(e) => setExtra(e.target.value)} /></label>
        </div>
      </div>
      <Err msg={error} />
      <div className="tp-savebar">
        <span><strong>{present}</strong>/{joined.length} present{leave ? ` · ${leave} on leave` : ''}</span>
        <button type="button" className="button primary" disabled={pending || !rows} onClick={save}><Check size={15} /> {pending ? 'Saving…' : saved ? 'Update class' : 'Save class'}</button>
      </div>
      </>}
      {holiday && <Err msg={error} />}
    </div>
  )
}

/** A day with no class, with a remark: this batch, the whole branch, or (head office) every branch. Days ahead too. */
function HolidayModal({ batchId, day, everyBranch, onClose, onDone }: { batchId: string; day: string; everyBranch: boolean; onClose: () => void; onDone: (m: string) => void }) {
  const [f, setF] = useState<{ day: string; scope: HolidayScope; remark: string }>({ day, scope: 'branch', remark: '' })
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  const scopes: [HolidayScope, string][] = [['batch', 'Only this batch'], ['branch', 'Every batch of the branch'], ...(everyBranch ? [['all', 'Every branch'] as [HolidayScope, string]] : [])]
  return (
    <Modal title="Mark a holiday" onClose={onClose}>
      <div className="form-grid" style={{ display: 'grid', gap: 12 }}>
        <p className="section-hint">No class that day: it is not a class day, so it does not count in anyone’s attendance, and no attendance is marked on it.</p>
        <label>Day<input type="date" value={f.day} onChange={(e) => e.target.value && setF({ ...f, day: e.target.value })} /></label>
        <div className="seg tp-seg" role="radiogroup" aria-label="Holiday for">
          {scopes.map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={f.scope === k} className={f.scope === k ? 'on' : ''} onClick={() => setF({ ...f, scope: k })}>{l}</button>)}
        </div>
        <label>Remark (why there is no class)<input value={f.remark} maxLength={300} autoFocus placeholder="e.g. Diwali, Gurpurab, trainer training day" onChange={(e) => setF({ ...f, remark: e.target.value })} /></label>
        <Err msg={error} />
        <div className="row-actions" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="button" onClick={onClose}>Cancel</button>
          <button type="button" className="button primary" disabled={pending || f.remark.trim().length < 2} onClick={() => start(async () => {
            setError('')
            const r = await setClassHolidayAction({ batchId, ...f })
            if (!r.ok) return setError(r.error ?? 'Could not save')
            onDone(`${fmt(f.day)} is a holiday${f.scope === 'all' ? ' in every branch' : f.scope === 'branch' ? ' for the whole branch' : ' for this batch'}: ${f.remark.trim()}`)
          })}><CalendarOff size={14} /> {pending ? 'Saving…' : 'Mark holiday'}</button>
        </div>
      </div>
    </Modal>
  )
}

/** The trainer who takes the class that day in place of the batch's trainer (or none again). Days ahead too. */
function StandInModal({ batchId, day, current, onClose, onDone }: { batchId: string; day: string; current: ClassDayInfo['standIn']; onClose: () => void; onDone: (m: string) => void }) {
  const [trainers, setTrainers] = useState<{ id: string; name: string }[] | null>(null)
  const [f, setF] = useState({ day, trainerId: current?.id ?? '', note: current?.note ?? '' })
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  useEffect(() => { standInTrainersAction().then((r) => r.ok ? setTrainers(r.data!) : setError(r.error)) }, [])
  const go = (trainerId: string | null) => start(async () => {
    setError('')
    const r = await setStandInAction({ batchId, day: f.day, trainerId, note: f.note || null })
    if (!r.ok) return setError(r.error ?? 'Could not save')
    const who = trainers?.find((x) => x.id === trainerId)?.name
    onDone(trainerId ? `${who ?? 'The stand-in'} takes the class of ${fmt(f.day)}` : `Stand-in taken off: the batch’s own trainer takes the class of ${fmt(f.day)}`)
  })
  return (
    <Modal title="Stand-in trainer" onClose={onClose}>
      <div className="form-grid" style={{ display: 'grid', gap: 12 }}>
        <p className="section-hint">The batch’s trainer is away: pick who takes the class that day. They see the class in their My Classes and mark that day’s attendance and topics.</p>
        <label>Day<input type="date" value={f.day} onChange={(e) => e.target.value && setF({ ...f, day: e.target.value })} /></label>
        <label>Trainer who takes the class
          <select value={f.trainerId} onChange={(e) => setF({ ...f, trainerId: e.target.value })} disabled={!trainers}>
            <option value="">{trainers ? 'Pick a trainer…' : 'Loading…'}</option>
            {(trainers ?? []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </label>
        <label>Remark (optional)<input value={f.note} maxLength={300} placeholder="e.g. trainer on leave, trainer unwell" onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
        <Err msg={error} />
        <div className="row-actions" style={{ justifyContent: 'space-between' }}>
          {current && f.day === day ? <button type="button" className="button" disabled={pending} onClick={() => go(null)}>Remove stand-in</button> : <span />}
          <span className="row-actions">
            <button type="button" className="button" onClick={onClose}>Cancel</button>
            <button type="button" className="button primary" disabled={pending || !f.trainerId} onClick={() => go(f.trainerId)}><Repeat size={14} /> {pending ? 'Saving…' : 'Set stand-in'}</button>
          </span>
        </div>
      </div>
    </Modal>
  )
}

// A topic is complete when the trainer ticked it AND the student ticked it in their portal; once a student confirmed a
// topic the trainer ticked, it is locked (neither side can untick it). Whole batch: one tick for everyone; Each student:
// every student has their own syllabus (their own course, their own pace).
function SyllabusTab({ batchId, t, focus = null, onChanged }: { batchId: string; t: Teaching; focus?: string | null; onChanged: () => void }) {
  const [mode, setMode] = useState<'batch' | 'student'>(focus ? 'student' : 'batch')
  return (
    <div className="tp-syl">
      <div className="tp-syl-mode">
        <div className="seg tp-seg" role="radiogroup" aria-label="Mark the syllabus for">
          <button type="button" role="radio" aria-checked={mode === 'batch'} className={mode === 'batch' ? 'on' : ''} onClick={() => setMode('batch')}><Users size={13} /> Whole batch</button>
          <button type="button" role="radio" aria-checked={mode === 'student'} className={mode === 'student' ? 'on' : ''} onClick={() => setMode('student')}><UserCheck size={13} /> Each student</button>
        </div>
        <small>{mode === 'batch' ? 'One tick marks the topic taught for every student on that course (each student keeps it on their own syllabus).' : 'Every student has their own syllabus (their own course): tick what you taught each one.'}</small>
      </div>
      {mode === 'batch' ? <BatchSyllabus batchId={batchId} t={t} onChanged={onChanged} /> : <StudentsSyllabus batchId={batchId} focus={focus} onChanged={onChanged} />}
    </div>
  )
}

function BatchSyllabus({ batchId, t, onChanged }: { batchId: string; t: Teaching; onChanged: () => void }) {
  const notify = useNotify()
  const [pending, start] = useTransition()
  const [sel, setSel] = useState<string[]>([])
  const [day, setDay] = useState(todayIso())
  if (!t.topics.length) return <p className="section-hint">The students&apos; courses have no syllabus yet. Head office, the branch manager or the academic manager sets it on Courses → Syllabus.</p>
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, msg?: string) => start(async () => { const r = await fn(); if (!r.ok) notify(r.error ?? 'Could not save'); else if (msg) notify(msg); onChanged() })
  const toggle = (x: BatchTopic) => run(() => setTopicCoveredAction(batchId, x.id, x.coveredOn ? null : todayIso()))
  const moduleOf = (m: string | null) => t.topics.filter((x) => x.module === m)
  const complete = t.topics.filter((x) => x.locked).length
  const free = t.topics.filter((x) => !x.locked)
  const pick = (id: string, v: boolean) => setSel((p) => (v ? [...new Set([...p, id])] : p.filter((x) => x !== id)))
  const upTo = (i: number) => setSel(t.topics.slice(0, i + 1).filter((x) => !x.locked && !x.coveredOn).map((x) => x.id))
  const bulk = (done: boolean) => start(async () => {
    const r = await setTopicsCoveredAction(batchId, sel, done ? day : null)
    if (!r.ok) { notify(r.error ?? 'Could not save'); return }
    const d = r.data as { changed: number; locked: number }
    notify(`${d.changed} topic${d.changed === 1 ? '' : 's'} marked ${done ? `taught on ${fmt(day)}` : 'not done'}${d.locked ? ` · ${d.locked} locked (left as they are)` : ''}`)
    setSel([]); onChanged()
  })
  return (
    <>
      <p className="section-hint" style={{ margin: '0 0 8px' }}>Each student follows the syllabus of their own course. Tick any topic of any module when you have taught it, in any order; each student ticks it too in their portal. When both have, it is complete and locked. What an earlier trainer ticked stays ticked. {complete} of {t.topics.length} topics complete.</p>
      <div className="tp-bulkbar" style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', padding: 8, marginBottom: 8, borderRadius: 10, background: sel.length ? 'rgba(74,74,244,0.07)' : 'rgba(148,163,184,0.08)' }}>
        <strong style={{ fontSize: 12.5 }}>Bulk · {sel.length} selected</strong>
        <button type="button" className="link-button" onClick={() => setSel(free.filter((x) => !x.coveredOn).map((x) => x.id))}>Select all not done</button>
        <button type="button" className="link-button" onClick={() => setSel(free.map((x) => x.id))}>Select all</button>
        {sel.length > 0 && <button type="button" className="link-button" onClick={() => setSel([])}>Clear</button>}
        <label style={{ display: 'inline-flex', gap: 4, alignItems: 'center', fontSize: 12.5 }}>Taught on<input type="date" value={day} max={todayIso()} onChange={(e) => e.target.value && setDay(e.target.value)} /></label>
        <button type="button" className="button primary" style={{ padding: '4px 10px' }} disabled={pending || !sel.length} onClick={() => bulk(true)}><Check size={13} /> Mark {sel.length || ''} done</button>
        <button type="button" className="filter-button" style={{ padding: '4px 10px' }} disabled={pending || !sel.length} onClick={() => bulk(false)}>Mark not done</button>
      </div>
      {t.syllabusFile && t.courseId && <a className="filter-button" href={`/api/syllabus/${t.courseId}`} style={{ marginBottom: 10 }}><FileText size={14} /> {t.syllabusFile}</a>}
      {t.topics.map((x, i) => {
        const first = i === 0 || t.topics[i - 1].module !== x.module
        const left = moduleOf(x.module).filter((y) => !y.coveredOn)
        return (
          <div key={x.id}>
            {first && x.module && <h4>{x.module}
              {left.length > 0 && <button type="button" className="link-button" disabled={pending} onClick={() => run(() => setModuleCoveredAction(batchId, left.map((y) => y.id)), `${x.module}: ${left.length} topic${left.length === 1 ? '' : 's'} marked done`)}><Check size={12} /> Mark module done</button>}</h4>}
            <div className={`tp-syl-row${x.coveredOn ? ' done' : ''}`}>
              <input type="checkbox" aria-label={`Select ${x.title}`} disabled={x.locked} checked={sel.includes(x.id)} onChange={(e) => pick(x.id, e.target.checked)} style={{ marginRight: 4 }} />
              <button type="button" disabled={pending || x.locked} onClick={() => toggle(x)} title={x.locked ? 'Locked: you and your students both marked it complete' : undefined} aria-label={x.locked ? 'Locked' : x.coveredOn ? 'Mark not done' : 'Mark done today'}>{x.locked ? <Lock size={12} /> : x.coveredOn ? <Check size={13} /> : i + 1}</button>
              <span>{x.title}{!x.locked && !x.coveredOn && <button type="button" className="link-button" style={{ marginLeft: 8, fontSize: 11, whiteSpace: 'nowrap' }} onClick={() => upTo(i)} title="Select every topic not done up to this one">↑ select up to here</button>}</span>
              <small>{x.coveredOn ? `Taught to all · ${fmt(x.coveredOn)}` : x.taught ? `Taught ${x.taught}/${x.members}` : 'Not yet'} · Students done: {x.confirmed}/{x.members}{x.locked ? ' · Locked' : ''}</small>
            </div>
          </div>
        )
      })}
    </>
  )
}

/** Each student's own syllabus (of their own course): the trainer ticks what they taught that student. */
function StudentsSyllabus({ batchId, focus = null, onChanged }: { batchId: string; focus?: string | null; onChanged: () => void }) {
  const notify = useNotify()
  const [list, setList] = useState<StudentSyllabus[] | null>(null)
  const [who, setWho] = useState<string | null>(focus)
  const [q, setQ] = useState('')
  const [pending, start] = useTransition()
  const [sel, setSel] = useState<string[]>([])
  const [also, setAlso] = useState<string[]>([])
  const [day, setDay] = useState(todayIso())
  const [picking, setPicking] = useState(false)
  const load = () => batchStudentSyllabusAction(batchId).then((r) => {
    if (!r.ok) { notify(r.error); setList([]); return }
    setList(r.data!); setWho((w) => w ?? r.data![0]?.registrationId ?? null)
  })
  useEffect(() => { setList(null); setWho(focus); void load() }, [batchId]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!list) return <p className="section-hint">Loading…</p>
  if (!list.length) return <p className="section-hint">No students in this batch yet.</p>
  const s = list.find((x) => x.registrationId === who) ?? list[0]
  const run = (ids: string[], on: boolean, msg?: string) => start(async () => {
    const r = await setStudentTopicsAction(batchId, s.registrationId, ids, on ? todayIso() : null)
    if (!r.ok) { notify(r.error); return }
    if (msg) notify(msg)
    await load(); onChanged()
  })
  const pct = (x: StudentSyllabus) => (x.topics.length ? Math.round((x.done / x.topics.length) * 100) : 0)
  // the same course as this student: their topics are the same, so a bulk tick fits them too
  const sameCourse = list.filter((x) => x.registrationId !== s.registrationId && x.course === s.course)
  const pick = (id: string, v: boolean) => setSel((p) => (v ? [...new Set([...p, id])] : p.filter((x) => x !== id)))
  const bulk = (done: boolean) => start(async () => {
    const regs = [s.registrationId, ...also]
    const r = await setStudentsTopicsAction(batchId, regs, sel, done ? day : null)
    if (!r.ok) { notify(r.error ?? 'Could not save'); return }
    const d = r.data as { students: number; failed: number; reason: string | null }
    notify(`${sel.length} topic${sel.length === 1 ? '' : 's'} marked ${done ? `taught on ${fmt(day)}` : 'not taught'} for ${d.students} student${d.students === 1 ? '' : 's'}${d.failed ? ` · ${d.failed} not changed (${d.reason})` : ''}`)
    setSel([]); setAlso([]); setPicking(false)
    await load(); onChanged()
  })
  const shown = q.trim() ? list.filter((x) => `${x.name} ${x.regNo}`.toLowerCase().includes(q.trim().toLowerCase())) : list
  return (
    <div className="tp-ss">
      <div className="tp-ss-side">
        {list.length > 8 && <input className="tp-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a student…" aria-label="Find a student" />}
        <div className="tp-ss-list" role="tablist" aria-label="Students">
          {shown.map((x) => (
            <button key={x.registrationId} type="button" role="tab" aria-selected={x.registrationId === s.registrationId} className={x.registrationId === s.registrationId ? 'on' : ''} onClick={() => { setWho(x.registrationId); setSel([]); setAlso([]); setPicking(false) }}>
              <span><strong>{x.name}</strong><small>{x.done}/{x.topics.length} topics{x.course ? ` · ${x.course}` : ''}</small></span>
              <i className="tp-ss-bar"><b style={{ width: `${pct(x)}%` }} /></i>
            </button>
          ))}
        </div>
      </div>
      <div className="tp-ss-body">
        <div className="tp-ss-head">
          <div><strong>{s.name}</strong><small>{s.regNo}{s.course ? ` · ${s.course}` : ''} · {s.done} of {s.topics.length} taught · {s.complete} complete</small></div>
          {s.topics.some((x) => !x.coveredOn) && <button type="button" className="filter-button" disabled={pending} onClick={() => { const ids = s.topics.filter((x) => !x.coveredOn).map((x) => x.id); run(ids, true, `${s.name}: all ${ids.length} topics marked taught`) }}><Check size={13} /> Mark all taught</button>}
        </div>
        {s.topics.length > 0 && (
          <div style={{ display: 'grid', gap: 6, padding: 8, margin: '6px 0 8px', borderRadius: 10, background: sel.length ? 'rgba(74,74,244,0.07)' : 'rgba(148,163,184,0.08)' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
              <strong style={{ fontSize: 12.5 }}>Bulk · {sel.length} topic{sel.length === 1 ? '' : 's'}</strong>
              <button type="button" className="link-button" onClick={() => setSel(s.topics.filter((x) => !x.coveredOn && !x.locked).map((x) => x.id))}>Select all not taught</button>
              {sel.length > 0 && <button type="button" className="link-button" onClick={() => setSel([])}>Clear</button>}
              <label style={{ display: 'inline-flex', gap: 4, alignItems: 'center', fontSize: 12.5 }}>Taught on<input type="date" value={day} max={todayIso()} onChange={(e) => e.target.value && setDay(e.target.value)} /></label>
              <button type="button" className="filter-button" style={{ padding: '4px 10px' }} disabled={!sameCourse.length} onClick={() => setPicking((v) => !v)} title={sameCourse.length ? undefined : 'Nobody else in this batch is on this course'}><Users size={13} /> Also for {also.length ? `${also.length} more` : 'other students'}</button>
              <button type="button" className="button primary" style={{ padding: '4px 10px' }} disabled={pending || !sel.length} onClick={() => bulk(true)}><Check size={13} /> Mark taught{also.length ? ` for ${also.length + 1}` : ''}</button>
              <button type="button" className="filter-button" style={{ padding: '4px 10px' }} disabled={pending || !sel.length} onClick={() => bulk(false)}>Mark not taught</button>
            </div>
            {picking && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                <small>Same course ({s.course ?? 'no course'}):</small>
                <button type="button" className="link-button" onClick={() => setAlso(sameCourse.map((x) => x.registrationId))}>All {sameCourse.length}</button>
                {also.length > 0 && <button type="button" className="link-button" onClick={() => setAlso([])}>None</button>}
                {sameCourse.map((x) => (
                  <label key={x.registrationId} className="checkbox-row" style={{ fontSize: 12.5 }}><input type="checkbox" checked={also.includes(x.registrationId)} onChange={(e) => setAlso((a) => (e.target.checked ? [...a, x.registrationId] : a.filter((y) => y !== x.registrationId)))} /> {x.name}</label>
                ))}
              </div>
            )}
          </div>
        )}
        {!s.topics.length ? <p className="section-hint">This student&apos;s course has no syllabus yet.</p> : s.topics.map((x, i) => {
          const first = i === 0 || s.topics[i - 1].module !== x.module
          const left = s.topics.filter((y) => y.module === x.module && !y.coveredOn)
          const fixed = x.locked || x.by === 'earlier'
          return (
            <div key={x.id}>
              {first && x.module && <h4>{x.module}
                {left.length > 0 && <button type="button" className="link-button" disabled={pending} onClick={() => run(left.map((y) => y.id), true, `${s.name} · ${x.module}: ${left.length} topic${left.length === 1 ? '' : 's'} marked`)}><Check size={12} /> Mark module done</button>}</h4>}
              <div className={`tp-syl-row${x.coveredOn ? ' done' : ''}`}>
                <input type="checkbox" aria-label={`Select ${x.title}`} disabled={fixed} checked={sel.includes(x.id)} onChange={(e) => pick(x.id, e.target.checked)} style={{ marginRight: 4 }} />
                <button type="button" disabled={pending || fixed} onClick={() => run([x.id], !x.coveredOn)}
                  title={x.locked ? 'Locked: the trainer and the student both marked it complete' : x.by === 'earlier' ? `Ticked by ${x.byName ?? 'an earlier trainer'} (another batch): it stays` : undefined}
                  aria-label={x.locked ? 'Locked' : x.coveredOn ? 'Mark not taught' : 'Mark taught today'}>{x.locked ? <Lock size={12} /> : x.coveredOn ? <Check size={13} /> : i + 1}</button>
                <span>{x.title}</span>
                <small>{x.coveredOn ? `Taught ${fmt(x.coveredOn)}${x.by === 'earlier' ? ` · by ${x.byName ?? 'an earlier trainer'}` : ''}` : 'Not yet'} · {x.confirmed ? 'Student: done' : 'Student: not yet'}{x.locked ? ' · Locked' : ''}</small>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function TestsTab({ batchId, t, roster, onChanged }: { batchId: string; t: Teaching; roster: RosterRow[]; onChanged: (m?: string) => void }) {
  const [adding, setAdding] = useState(false)
  const [openId, setOpenId] = useState<string | null>(t.tests[0]?.id ?? null)
  const test = t.tests.find((x) => x.id === openId) ?? null
  return (
    <div>
      <div className="tp-tests-top">
        <div className="tp-chips">{t.tests.map((x) => <button key={x.id} type="button" className={x.id === openId ? 'on' : ''} onClick={() => setOpenId(x.id)}>{x.title}<small>{fmt(x.date)}</small></button>)}</div>
        <button type="button" className="button primary small" onClick={() => setAdding(true)}><Plus size={14} /> New test</button>
      </div>
      {!t.tests.length && <p className="section-hint">No test yet. Add one (title, date and total marks), then enter each student&apos;s marks.</p>}
      {test && <MarksSheet key={test.id} test={test} roster={roster} onChanged={onChanged} />}
      {adding && <NewTest batchId={batchId} onClose={() => setAdding(false)} onDone={(id) => { setAdding(false); setOpenId(id); onChanged('Test added: now enter the marks') }} />}
    </div>
  )
}

function MarksSheet({ test, roster, onChanged }: { test: TestRow; roster: RosterRow[]; onChanged: (m?: string) => void }) {
  const [vals, setVals] = useState<Record<string, string>>(Object.fromEntries(test.marks.map((m) => [m.registrationId, m.score == null ? '' : String(m.score)])))
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  const [busy, setBusy] = useState<string | null>(null)
  const sheet = (rid: string) => test.marks.find((m) => m.registrationId === rid)?.sheetDocId ?? null
  const scores = roster.map((r) => Number(vals[r.registrationId])).filter((n, k) => vals[roster[k].registrationId] !== '' && !Number.isNaN(n))
  const avg = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null
  const save = () => start(async () => {
    setError('')
    const rows = roster.map((r) => ({ registrationId: r.registrationId, score: vals[r.registrationId] === '' || vals[r.registrationId] == null ? null : Number(vals[r.registrationId]) }))
    const res = await saveTestMarksAction(test.id, rows)
    if (!res.ok) return setError(res.error)
    onChanged(`Marks saved for ${test.title}`)
  })
  const upload = async (rid: string, f: File) => {
    setBusy(rid)
    const fd = new FormData(); fd.set('what', 'sheet'); fd.set('testId', test.id); fd.set('registrationId', rid); fd.set('file', f)
    const r = await fetch('/api/teaching', { method: 'POST', body: fd }).then((x) => x.json()).catch(() => ({ ok: false, error: 'Upload failed' }))
    setBusy(null)
    if (!r.ok) return setError(r.error)
    onChanged('Answer sheet uploaded')
  }
  return (
    <div className="tp-sheet">
      <div className="tp-sheet-head"><strong>{test.title}</strong><span>{fmt(test.date)} · total {test.maxScore} marks{avg != null ? ` · class average ${avg}/${test.maxScore}` : ''}</span>
        <DeleteButton what={`Test “${test.title}” and its marks`} run={() => deleteTestAction(test.id)} onDone={() => onChanged()} /></div>
      <div className="tp-test-files">
        {test.files.map((f) => (
          <span key={f.id} className="tp-test-file"><a href={`/api/test-files/${f.id}`}><FileText size={13} /> {f.name}</a>
            <DeleteButton word="Remove" what={`file ${f.name}`} text={`${f.name} is taken off this test; students no longer see it.`} done="File removed" run={() => deleteTestFileAction(f.id)} onDone={() => onChanged()} /></span>
        ))}
        <label className="filter-button" style={{ cursor: 'pointer' }}><Plus size={13} /> {test.files.length ? 'Add files' : 'Add files (question paper, answer key…)'}
          <input type="file" multiple accept="application/pdf,image/*" hidden onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; if (!files.length) return
            start(async () => { const problem = await uploadTestFiles(test.id, files); if (problem) setError(problem); onChanged(problem ? undefined : `${files.length} file${files.length === 1 ? '' : 's'} added to ${test.title}`) }) }} /></label>
      </div>
      <div className="table-scroll"><table>
        <thead><tr><th>Student</th><th>Marks obtained</th><th>%</th><th>Answer sheet</th></tr></thead>
        <tbody>{roster.map((r) => {
          const v = vals[r.registrationId] ?? ''
          const pct = v !== '' ? Math.round((Number(v) / test.maxScore) * 100) : null
          const doc = sheet(r.registrationId)
          return (
            <tr key={r.registrationId}>
              <td><strong>{r.name}</strong><small style={{ display: 'block' }}>{r.regNo}</small></td>
              <td><input className="tp-mark" inputMode="numeric" value={v} placeholder="—" onChange={(e) => setVals({ ...vals, [r.registrationId]: e.target.value.replace(/\D/g, '').slice(0, 4) })} aria-label={`Marks of ${r.name}`} /> <span className="section-hint">/ {test.maxScore}</span></td>
              <td>{pct == null ? '—' : <span className={`status-badge status-${pct >= 75 ? 'green' : pct >= 50 ? 'amber' : 'red'}`}><span className="status-dot" />{pct}%</span>}</td>
              <td><div className="row-actions">
                {doc && <a className="filter-button" href={`/documents/${doc}`} target="_blank" rel="noreferrer"><ExternalLink size={13} /> View</a>}
                <label className="filter-button" style={{ cursor: 'pointer' }}><Camera size={13} /> {busy === r.registrationId ? 'Uploading…' : doc ? 'Replace' : 'Photo'}<input type="file" accept="image/*,application/pdf" capture="environment" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(r.registrationId, f) }} /></label>
              </div></td>
            </tr>
          )
        })}</tbody>
      </table></div>
      <Err msg={error} />
      <div className="modal-actions"><button type="button" className="button primary" disabled={pending} onClick={save}><Check size={15} /> {pending ? 'Saving…' : 'Save marks'}</button></div>
    </div>
  )
}

function NewTest({ batchId, onClose, onDone }: { batchId: string; onClose: () => void; onDone: (id: string) => void }) {
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  return (
    <Modal title="New test" onClose={onClose}>
      <form onSubmit={(e) => {
        e.preventDefault(); const fd = new FormData(e.currentTarget)
        const files = (fd.getAll('files') as File[]).filter((f) => f.size > 0)
        start(async () => {
          const r = await createTestAction(batchId, { title: String(fd.get('title') ?? ''), date: String(fd.get('date') ?? ''), maxScore: Number(fd.get('max')) })
          if (!r.ok) return setError(r.error)
          const problem = files.length ? await uploadTestFiles(r.data!.id, files) : null
          if (problem) setError(`The test was added, but a file was not: ${problem}`)
          onDone(r.data!.id)
        })
      }}>
        <div className="form-grid">
          <label style={{ gridColumn: '1 / -1' }}>Test title<span className="required-mark">*</span><input name="title" required placeholder="e.g. Unit test 1 — HTML & CSS" /></label>
          <label>Test date<span className="required-mark">*</span><input name="date" type="date" required defaultValue={todayIso()} /></label>
          <label>Total marks<span className="required-mark">*</span><input name="max" type="number" min={1} max={1000} required defaultValue={50} /></label>
          <label style={{ gridColumn: '1 / -1' }}>Files (optional: question paper, answer key… PDF or pictures, several at once)<input name="files" type="file" multiple accept="application/pdf,image/*" /></label>
        </div>
        <p className="section-hint" style={{ margin: '4px 0 0' }}>The students of this batch see the test, its files and their marks in their portal.</p>
        <Err msg={error} />
        <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={pending}>{pending ? 'Adding…' : 'Add test'}</button></div>
      </form>
    </Modal>
  )
}

/** No batch yet: notes shared by other trainers (and their own) and the calendar still work. */
function NoBatch() {
  const [tab, setTab] = useState<'notes' | 'calendar'>('notes')
  return (
    <>
      <div className="panel hd-empty"><Users size={34} /><p>No batch is assigned to you yet. The academic manager or counselor puts you on a batch.</p></div>
      <div className="panel tp-main" style={{ marginTop: 14 }}>
        <div className="cd-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'notes'} className={tab === 'notes' ? 'on' : ''} onClick={() => setTab('notes')}><FileText size={14} /> Notes</button>
          <button type="button" role="tab" aria-selected={tab === 'calendar'} className={tab === 'calendar' ? 'on' : ''} onClick={() => setTab('calendar')}><CalendarDays size={14} /> Calendar</button>
        </div>
        <div className="tp-body">{tab === 'notes' ? <NotesTab batchId={null} batchName="" /> : <CalendarTab />}</div>
      </div>
    </>
  )
}

function NotesTab({ batchId, batchName }: { batchId: string | null; batchName: string }) {
  const [notes, setNotes] = useState<NoteRow[] | null>(null)
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<NoteRow | null>(null)
  const [view, setView] = useState<'batch' | 'shared' | 'mine'>(batchId ? 'batch' : 'shared')
  const notify = useNotify()
  const load = () => listNotesAction(null).then((r) => setNotes(r.ok ? r.data! : []))
  useEffect(() => { void load() }, [batchId])
  const list = (notes ?? []).filter((n) => (view === 'batch' ? n.batchId === batchId : view === 'mine' ? n.mine : n.shareTrainers && !n.mine))
  return (
    <div>
      <div className="tp-tests-top">
        <div className="tp-chips">{batchId && <button type="button" className={view === 'batch' ? 'on' : ''} onClick={() => setView('batch')}>This batch</button>}<button type="button" className={view === 'shared' ? 'on' : ''} onClick={() => setView('shared')}>Shared by other trainers</button><button type="button" className={view === 'mine' ? 'on' : ''} onClick={() => setView('mine')}>Shared by me</button></div>
        <button type="button" className="button primary small" onClick={() => setAdding(true)}><Plus size={14} /> Share notes</button>
      </div>
      {notes === null ? <p className="section-hint">Loading…</p> : !list.length ? <p className="section-hint">{view === 'batch' ? 'No notes for this batch yet. Share a link (Google Drive, YouTube…) or a PDF.' : view === 'mine' ? 'You have not shared notes yet.' : 'No trainer has shared notes yet.'}</p> : (
        <div className="tp-notes">
          {list.map((n) => (
            <div key={n.id} className="tp-note">
              <span className="tp-note-ic">{n.url ? <Link2 size={17} /> : <FileText size={17} />}</span>
              <div>
                <strong>{n.title}</strong>
                {n.body && <p>{n.body}</p>}
                <small>{n.by ?? '—'} · {fmt(n.at)}{n.batch ? ` · ${n.batch}` : ''} · {[n.shareStudents && 'students', n.shareTrainers && 'trainers'].filter(Boolean).join(' & ') || 'only me'}</small>
                <div className="row-actions" style={{ marginTop: 6 }}>
                  {n.url && <a className="filter-button" href={n.url} target="_blank" rel="noreferrer"><ExternalLink size={13} /> Open link</a>}
                  {n.fileName && <a className="filter-button" href={`/api/notes/${n.id}`}><FileText size={13} /> {n.fileName}</a>}
                  {n.mine && <button type="button" className="filter-button" onClick={() => setEditing(n)}><Pencil size={13} /> Edit</button>}
                  {n.mine && <DeleteButton label what={`Note “${n.title}”`} run={() => deleteNoteAction(n.id)} onDone={() => void load()} />}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
      {adding && <NewNote batchId={batchId} batchName={batchName} onClose={() => setAdding(false)} onDone={() => { setAdding(false); notify('Notes shared'); void load() }} />}
      {editing && <NewNote note={editing} batchId={editing.batchId} batchName={editing.batch ?? ''} onClose={() => setEditing(null)} onDone={() => { setEditing(null); notify('Note saved'); void load() }} />}
    </div>
  )
}

/** Share a new note, or (note) change one already shared: a file chosen here replaces its file. */
function NewNote({ note, batchId, batchName, onClose, onDone }: { note?: NoteRow; batchId: string | null; batchName: string; onClose: () => void; onDone: () => void }) {
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  return (
    <Modal title={note ? 'Edit note' : 'Share notes'} onClose={onClose}>
      <form onSubmit={(e) => {
        e.preventDefault(); const fd = new FormData(e.currentTarget)
        fd.set('what', 'note'); fd.set('batchId', batchId ?? ''); if (note) fd.set('noteId', note.id); fd.set('shareStudents', batchId && fd.get('ss') ? '1' : ''); fd.set('shareTrainers', fd.get('st') ? '1' : '')
        if (!batchId && !fd.get('st')) return setError('Without a batch, notes can only be shared with trainers')
        start(async () => { const r = await fetch('/api/teaching', { method: 'POST', body: fd }).then((x) => x.json()).catch(() => ({ ok: false, error: 'Could not send' })); if (!r.ok) return setError(r.error); onDone() })
      }}>
        <div className="form-grid" style={{ gridTemplateColumns: '1fr' }}>
          <label>Title<span className="required-mark">*</span><input name="title" required maxLength={150} defaultValue={note?.title} placeholder="e.g. Flexbox cheat sheet" /></label>
          <label>Link (optional)<input name="url" type="url" defaultValue={note?.url ?? ''} placeholder="https://drive.google.com/…" /></label>
          <label className="full-label">Text (optional)<textarea name="body" rows={3} maxLength={5000} defaultValue={note?.body ?? ''} placeholder="What it is, what to read before the next class…" /></label>
          <label>{note?.fileName ? `Replace the file ${note.fileName} (optional)` : 'File (optional, PDF or picture, up to 10 MB)'}<input name="file" type="file" accept="application/pdf,image/*" /></label>
          {batchId && <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input name="ss" type="checkbox" defaultChecked={note ? note.shareStudents : true} style={{ width: 'auto', margin: 0 }} /> Students of {batchName} see it in their portal</label>}
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input name="st" type="checkbox" defaultChecked={note ? note.shareTrainers : !batchId} style={{ width: 'auto', margin: 0 }} /> Share with all trainers (every branch)</label>
        </div>
        <Err msg={error} />
        <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={pending}>{pending ? 'Saving…' : note ? 'Save' : 'Share'}</button></div>
      </form>
    </Modal>
  )
}

function CalendarTab() {
  const [month, setMonth] = useState(todayIso().slice(0, 7))
  const [days, setDays] = useState<CalendarDay[] | null>(null)
  const [pick, setPick] = useState<string | null>(null)
  useEffect(() => { setDays(null); teachingCalendarAction(month).then((r) => setDays(r.ok ? r.data! : [])) }, [month])
  const [y, m] = month.split('-').map(Number)
  const first = new Date(Date.UTC(y, m - 1, 1)), count = new Date(Date.UTC(y, m, 0)).getUTCDate(), lead = (first.getUTCDay() + 6) % 7
  const shift = (d: number) => { const x = new Date(Date.UTC(y, m - 1 + d, 1)); setMonth(x.toISOString().slice(0, 7)); setPick(null) }
  const byDay = useMemo(() => { const map = new Map<string, CalendarDay[]>(); for (const d of days ?? []) map.set(d.date, [...(map.get(d.date) ?? []), d]); return map }, [days])
  const today = todayIso()
  return (
    <div className="tp-cal-wrap">
      <div className="tp-cal-head"><button type="button" className="filter-button icon-only" onClick={() => shift(-1)} aria-label="Earlier"><ChevronLeft size={15} /></button><strong>{first.toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</strong><button type="button" className="filter-button icon-only" onClick={() => shift(1)} aria-label="Later"><ChevronRight size={15} /></button></div>
      <div className="tp-cal">
        {WEEKDAYS.map((w) => <b key={w}>{w}</b>)}
        {Array.from({ length: lead }, (_, k) => <span key={`l${k}`} className="pad" />)}
        {Array.from({ length: count }, (_, k) => {
          const iso = `${month}-${String(k + 1).padStart(2, '0')}`
          const list = byDay.get(iso) ?? []
          return (
            <button key={iso} type="button" className={`${list.length ? 'has' : ''}${iso === today ? ' today' : ''}${pick === iso ? ' on' : ''}`} onClick={() => setPick(iso)} disabled={!list.length}>
              <em>{k + 1}</em>{list.slice(0, 2).map((d, i) => <small key={i} className={d.kind === 'class' ? '' : d.kind}>{d.kind === 'test' ? `Test · ${d.topic}` : d.batch}</small>)}{list.length > 2 && <small>+{list.length - 2}</small>}
            </button>
          )
        })}
      </div>
      {pick && (
        <div className="tp-cal-day">
          <h3>{fmt(pick)}</h3>
          {(byDay.get(pick) ?? []).map((d, i) => (
            <div key={i}>
              <strong>{d.kind === 'test' ? `Test: ${d.topic}` : d.batch}</strong>{d.kind === 'test' ? <span> · {d.batch}</span> : d.time && <span> · {d.time}</span>}
              {d.kind === 'class' && <><p>{d.topic ?? 'No topic recorded'}</p><small>{d.present}/{d.marked} present · {d.members} in batch</small></>}
              {d.kind === 'planned' && <><p>Class coming up</p><small>{d.members} in batch</small></>}
              {d.kind === 'test' && <><p>Out of {d.maxScore}</p><small>{d.graded}/{d.members} marked</small></>}
            </div>
          ))}
        </div>
      )}
      <p className="section-hint tp-cal-key"><small>Class held</small><small className="planned">Coming up</small><small className="test">Test</small></p>
      {days && !days.length && <p className="section-hint">No class or test this month.</p>}
    </div>
  )
}

/** The batch's students; their capstone project: the title and tools the student gave, checked (and corrected) and approved here. */
function StudentsTab({ batchId, roster, asks = false, onSyllabus, onAttendance, onChanged }: {
  batchId: string; roster: RosterRow[]
  /** the batch's own trainer: per-student syllabus / attendance, a new class time, course complete */
  asks?: boolean
  onSyllabus: (registrationId: string) => void; onAttendance: () => void; onChanged: (m?: string) => void
}) {
  const [checking, setChecking] = useState<RosterRow | null>(null)
  const [timeFor, setTimeFor] = useState<RosterRow | null>(null)
  const [changeFor, setChangeFor] = useState<RosterRow | null>(null)
  const [notDone, setNotDone] = useState<{ name: string; msg: string } | null>(null)
  const [pending, start] = useTransition()
  const complete = (r: RosterRow) => start(async () => {
    const x = await askCourseCompleteAction(batchId, r.registrationId)
    if (!x.ok) { setNotDone({ name: r.name, msg: x.error }); return }
    onChanged(`${r.name}: course complete sent to the academic manager and the counselor`)
  })
  if (!roster.length) return <p className="section-hint">No students in this batch yet.</p>
  return (
    <>
      <div className="table-scroll"><table>
        <thead><tr><th>Student</th><th>Class time</th><th>Joined the batch</th><th>Course joining date</th><th>Attendance</th><th>Average score</th><th>Capstone project</th><th />{asks && <th>Actions</th>}</tr></thead>
        <tbody>{roster.map((r) => (
          <tr key={r.registrationId}>
            <td><strong>{r.name}</strong><small style={{ display: 'block' }}>{r.regNo}{r.course ? ` · ${r.course}` : ''}</small></td>
            <td><ClassTimeCell r={r} /></td>
            <td><strong>{fmt(r.batchJoinedOn)}</strong></td>
            <td title="Attendance counts from this day">{fmt(r.joinedOn)}</td>
            <td><AttendanceCell r={r} /></td>
            <td>{r.avgScore == null ? '—' : `${r.avgScore}% (${r.graded} graded)`}</td>
            <td>{r.capstoneId ? <><strong>{r.capstoneTitle ?? 'Untitled'}</strong>{r.capstoneTools && <small style={{ display: 'block' }}>{r.capstoneTools}</small>}</> : <small>Not sent yet</small>}</td>
            <td>{r.capstoneApproved ? <span className="status-badge status-green"><span className="status-dot" />Approved</span>
              : r.capstoneId ? <button type="button" className="filter-button" onClick={() => setChecking(r)}><Check size={13} /> Check &amp; approve</button> : null}</td>
            {asks && <td><div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
              <button type="button" className="filter-button" title="Tick this student's own syllabus" onClick={() => onSyllabus(r.registrationId)}><BookOpen size={13} /> Syllabus</button>
              <button type="button" className="filter-button" title="Mark this student present / absent / leave in today's class" onClick={onAttendance}><ClipboardCheck size={13} /> Attendance</button>
              <button type="button" className="filter-button" title="The student now comes at another time: ask the counselor to change it" onClick={() => setTimeFor(r)}><Clock size={13} /> New class time</button>
              <button type="button" className="filter-button" title="Ask the academic manager to move this student to another trainer (their attendance and syllabus stay)" onClick={() => setChangeFor(r)}><ArrowLeftRight size={13} /> Change trainer</button>
              <button type="button" className="filter-button" disabled={pending} title="Checks attendance, syllabus and project; then tells the academic manager and the counselor" onClick={() => complete(r)}><Award size={13} /> Course complete</button>
            </div></td>}
          </tr>
        ))}</tbody>
      </table></div>
      {changeFor && <AskChangeModal batchId={batchId} r={changeFor} onClose={() => setChangeFor(null)} onDone={() => { const n = changeFor.name; setChangeFor(null); onChanged(`Trainer change for ${n} sent to the academic manager`) }} />}
      {timeFor && <AskTimeModal batchId={batchId} r={timeFor} onClose={() => setTimeFor(null)} onDone={() => { const n = timeFor.name; setTimeFor(null); onChanged(`New class time for ${n} sent to the counselor`) }} />}
      {notDone && <Modal title={`Course not complete — ${notDone.name}`} onClose={() => setNotDone(null)}>
        <div className="form-error" role="alert" style={{ whiteSpace: 'pre-line' }}>{notDone.msg}</div>
        <p className="section-hint">When every point above is done, press Course complete again.</p>
        <div className="modal-actions"><button type="button" className="button primary" onClick={() => setNotDone(null)}>OK</button></div>
      </Modal>}
      {checking && <ApproveProject r={checking} onClose={() => setChecking(null)} onDone={() => { setChecking(null); onChanged(`${checking.name}’s project approved: it prints on the project certificate`) }} />}
    </>
  )
}

/** Attendance from the joining date to today: the %, then "present of class days" and how many days are not marked yet. */
export function AttendanceCell({ r }: { r: Pick<RosterRow, 'pct' | 'classDays' | 'presentDays' | 'markedDays' | 'joinedOn'> }) {
  const unmarked = Math.max(0, r.classDays - r.markedDays)
  const tip = `From the joining date (${fmt(r.joinedOn)}) to today: ${r.classDays} class day${r.classDays === 1 ? '' : 's'}, present on ${r.presentDays}, absent on ${r.markedDays - r.presentDays}${unmarked ? `, ${unmarked} not marked yet (counted as not present)` : ''}.`
  return (
    <span title={tip} style={{ cursor: 'help' }}>
      <span className={`status-badge status-${r.pct >= 80 ? 'green' : r.pct >= 60 ? 'amber' : 'red'}`}><span className="status-dot" />{r.classDays ? `${r.pct}%` : '—'}</span>
      <small style={{ display: 'block', marginTop: 3 }}>{r.classDays ? `${r.presentDays} of ${r.classDays} days` : 'No class day yet'}{unmarked ? <span className="text-amber"> · {unmarked} not marked</span> : null}</small>
    </span>
  )
}

function ApproveProject({ r, onClose, onDone }: { r: RosterRow; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ title: r.capstoneTitle ?? '', tools: r.capstoneTools ?? '' })
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  return (
    <Modal title={`Capstone project — ${r.name}`} onClose={onClose}>
      <p className="section-hint" style={{ margin: '-8px 0 12px' }}>Check the title and the tools the student sent; correct the spelling if needed. Once approved, the title prints on their project certificate and cannot be changed.</p>
      <div className="form-grid" style={{ gridTemplateColumns: '1fr' }}>
        <label>Project title<span className="required-mark">*</span><input value={f.title} maxLength={120} onChange={(e) => setF({ ...f, title: e.target.value })} /></label>
        <label>Tools used<input value={f.tools} maxLength={300} onChange={(e) => setF({ ...f, tools: e.target.value })} /></label>
      </div>
      <Err msg={error} />
      <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button>
        <button type="button" className="button primary" disabled={pending || f.title.trim().length < 3} onClick={() => start(async () => { const x = await approveCapstoneAction(r.capstoneId!, f); if (!x.ok) return setError(x.error); onDone() })}><Check size={14} /> {pending ? 'Approving…' : 'Approve project'}</button></div>
    </Modal>
  )
}

/** The trainer asks the academic manager to move a student to another trainer (another batch, also of another branch). */
function AskChangeModal({ batchId, r, onClose, onDone }: { batchId: string; r: RosterRow; onClose: () => void; onDone: () => void }) {
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  return (
    <Modal title={`Change trainer — ${r.name}`} onClose={onClose}>
      <p className="section-hint" style={{ margin: '-8px 0 12px' }}>The academic manager moves {r.name} into another batch with another trainer (in this branch or another). Their attendance and the syllabus ticked so far stay as they are, and the next trainer carries on from there.</p>
      <label className="form-grid" style={{ gridTemplateColumns: '1fr' }}>Why, and to whom if you know (for the academic manager)<input value={note} maxLength={300} autoFocus onChange={(e) => setNote(e.target.value)} placeholder="e.g. next module is taught by Aman; student moved to Mohali" /></label>
      <Err msg={error} />
      <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button>
        <button type="button" className="button primary" disabled={pending} onClick={() => start(async () => {
          const x = await askTrainerChangeAction(batchId, r.registrationId, note || null)
          if (!x.ok) return setError(x.error); onDone()
        })}><ArrowLeftRight size={14} /> {pending ? 'Sending…' : 'Send to the academic manager'}</button></div>
    </Modal>
  )
}

const HOURS = [60, 90, 120, 150, 180, 240, 300, 360]
/** The trainer asks the counselor for a student's new class time (the registration still has the old one). */
function AskTimeModal({ batchId, r, onClose, onDone }: { batchId: string; r: RosterRow; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ start: r.classStart ?? '10:00', minutes: r.classMinutes ?? 120, days: '', note: '' })
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  return (
    <Modal title={`New class time — ${r.name}`} onClose={onClose}>
      <p className="section-hint" style={{ margin: '-8px 0 12px' }}>Now on the registration: <strong>{r.classStart ? classWindowText(r.classStart, r.classMinutes) : 'not set'}</strong>. The counselor approves the new time, and the registration (and the finish date) follow it.</p>
      <div className="form-grid">
        <label>Class starts at<span className="required-mark">*</span><input type="time" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></label>
        <label>Class hours a day<span className="required-mark">*</span><select value={f.minutes} onChange={(e) => setF({ ...f, minutes: Number(e.target.value) })}>
          {[...new Set([...HOURS, f.minutes])].sort((a, b) => a - b).map((m) => <option key={m} value={m}>{m % 60 ? `${(m / 60).toFixed(1)} hours` : `${m / 60} hour${m === 60 ? '' : 's'}`}</option>)}</select></label>
        <label>Class days a week<select value={f.days} onChange={(e) => setF({ ...f, days: e.target.value })}><option value="">No change</option>{[1, 2, 3, 4, 5, 6, 7].map((d) => <option key={d} value={d}>{d}</option>)}</select></label>
        <label style={{ gridColumn: '1 / -1' }}>Why (for the counselor)<input value={f.note} maxLength={300} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="e.g. college timings changed" /></label>
      </div>
      <small>New: {classWindowText(f.start, f.minutes)}</small>
      <Err msg={error} />
      <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button>
        <button type="button" className="button primary" disabled={pending || !f.start} onClick={() => start(async () => {
          const x = await askClassTimeAction({ batchId, registrationId: r.registrationId, start: f.start, minutes: f.minutes, days: f.days ? Number(f.days) : null, note: f.note || null })
          if (!x.ok) return setError(x.error); onDone()
        })}><Clock size={14} /> {pending ? 'Sending…' : 'Send to the counselor'}</button></div>
    </Modal>
  )
}
