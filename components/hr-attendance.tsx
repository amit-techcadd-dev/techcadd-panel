'use client'
// Staff Attendance: who came in and when, against each day's shift, with absent days, weekly offs, holidays and leaves;
// edit times (head office), mark present with a remark, mark in / out by hand, the branch's HR rules, the sheet and a
// month calendar per employee. Period and filters live in the address (as on Expenses).
import { useEffect, useState, useTransition } from 'react'
import { usePathname } from 'next/navigation'
import { CalendarDays, ChevronLeft, ChevronRight, Clock, Download, Home, ListChecks, MapPin, Pencil, Settings2, Sun, Trash2, UserCheck, Undo2 } from 'lucide-react'
import {
  addHolidayAction, attendanceSheetAction, deleteDayAction, deleteHolidayAction, editTimesAction, employeeMonthAction, employeeMonthSheetAction, manualTapAction, markPresentAction, resetAttendanceAction, saveHrRulesAction,
} from '@/app/hr-attendance-actions'
import { saveBranchGeoAction } from '@/app/hr-face-actions'
import { DateInput } from '@/components/date-input'
import { BulkTimes, SeasonsForm } from '@/components/hr-seasons'
import { Err, Modal } from '@/components/modal'
import { useNavRouter } from '@/components/nav-progress'
import { useNotify } from '@/components/panel-shell'
import { Stat } from '@/components/summary-cards'
import type { AttReport, AttRow, CoreToday } from '@/modules/hr/attendance'
import type { SeasonRow } from '@/modules/hr/seasons'
import { ampm, breakRemark, duration, formatShift, inRemark, outRemark, type Tone } from '@/modules/hr/days'

/** update: change employees (who follows season timings) */
type Can = { times: boolean; present: boolean; approve: boolean; tap: boolean; plan: boolean; leave: boolean; export: boolean; update?: boolean }
type Opt = { id: string; name: string }
type Month = Awaited<ReturnType<typeof import('@/modules/hr/attendance').employeeMonth>>

const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const fmtDay = (k: string) => new Date(`${k}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
const iso = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
const SOURCE: Record<string, string> = { reader: 'Card reader', kiosk: 'Kiosk', manual: 'By hand', edit: 'Edited', face: 'Tablet', phone: 'Phone' }
const PAGE = 150

const TONE: Record<Tone, { bg: string; fg: string }> = {
  done: { bg: '#dcfce7', fg: '#166534' }, info: { bg: '#e0e7ff', fg: '#3730a3' }, late: { bg: '#fef3c7', fg: '#92400e' }, error: { bg: '#fee2e2', fg: '#991b1b' },
  off: { bg: '#f1f5f9', fg: '#475569' }, leave: { bg: '#f3e8ff', fg: '#6b21a8' }, '': { bg: '#f8fafc', fg: '#94a3b8' },
}
export function Pill({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  const t = TONE[tone] ?? TONE['']
  return <span style={{ display: 'inline-block', padding: '2px 9px', borderRadius: 999, background: t.bg, color: t.fg, fontSize: 11.5, fontWeight: 700, whiteSpace: 'nowrap' }}>{children}</span>
}

function presets(today: string): [string, string, string][] {
  const t = new Date(`${today}T00:00:00`)
  const add = (n: number) => { const d = new Date(t); d.setDate(d.getDate() + n); return iso(d) }
  return [
    ['Today', today, today], ['Yesterday', add(-1), add(-1)], ['This week', add(-((t.getDay() + 6) % 7)), today],
    ['This month', iso(new Date(t.getFullYear(), t.getMonth(), 1)), today], ['Last month', iso(new Date(t.getFullYear(), t.getMonth() - 1, 1)), iso(new Date(t.getFullYear(), t.getMonth(), 0))],
  ]
}

const mapUrl = (l: { lat: number; lng: number }) => `https://www.google.com/maps?q=${l.lat.toFixed(6)},${l.lng.toFixed(6)}`

export function HrAttendancePanel({ report: r, branches, isSuper, can, core = [] }: { report: AttReport; branches: Opt[]; isSuper: boolean; can: Can; core?: CoreToday[] }) {
  const router = useNavRouter()
  const notify = useNotify()
  const path = usePathname()
  const go = (patch: Partial<{ from: string; to: string; branch: string; emp: string; q: string }>) => {
    const v = { from: r.from, to: r.to, branch: r.branchId ?? '', emp: r.userId ?? '', q: r.q, ...patch }
    router.push(`${path}?${new URLSearchParams(Object.entries(v).filter(([, x]) => x))}`)
  }
  const [search, setSearch] = useState(r.q)
  const [shown, setShown] = useState(PAGE)
  const [editing, setEditing] = useState<AttRow | null>(null)
  const [presenting, setPresenting] = useState<{ row: AttRow; undo: boolean } | null>(null)
  const [calendar, setCalendar] = useState<{ userId: string; name: string } | null>(null)
  const [rules, setRules] = useState(false)
  const [seasons, setSeasons] = useState(false)
  const [bulk, setBulk] = useState(false)
  const [pastDay, setPastDay] = useState(false)
  const [tapping, setTapping] = useState(false)
  const [busy, start] = useTransition()
  const ps = presets(r.today)
  const active = ps.find(([, f, t]) => f === r.from && t === r.to)?.[0]
  const single = r.from === r.to
  const s = r.summary
  const title = single ? fmtDay(r.from) : `${fmtDay(r.from)} to ${fmtDay(r.to)}`
  const multiBranch = isSuper && !r.branchId
  const rows = r.rows.slice(0, shown)

  const download = () => start(async () => {
    const res = await attendanceSheetAction({ from: r.from, to: r.to, branchId: r.branchId, userId: r.userId, q: r.q })
    if (!res.ok) { notify(res.error); return }
    const url = URL.createObjectURL(new Blob([res.data!.csv], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a'); a.href = url; a.download = res.data!.name; document.body.appendChild(a); a.click(); a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  })

  return (
    <section className="page-container table-page col-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">HR / Staff Attendance</p>
          <h1>Staff Attendance</h1>
          <p className="subheading">{title}{isSuper ? ` · ${branches.find((b) => b.id === r.branchId)?.name ?? 'All branches'}` : ''}. From the card readers, the kiosk and by hand; weekly offs, holidays and leaves are never absent.</p>
        </div>
        <div className="row-actions">
          {(can.plan || can.leave) && r.rules && <button type="button" className="filter-button" onClick={() => setRules(true)}><Settings2 size={15} /> HR rules & holidays</button>}
          {can.plan && r.rules && <button type="button" className="filter-button" title="Office hours that change with the season" onClick={() => setSeasons(true)}><Sun size={15} /> Season timings</button>}
          {can.plan && !r.rules && isSuper && <button type="button" className="filter-button" title="Pick a branch first" disabled><Sun size={15} /> Season timings</button>}
          {can.times && <button type="button" className="filter-button" title="Edit any old date of one employee" onClick={() => setPastDay(true)}><Pencil size={15} /> Edit past day</button>}
          {can.times && <button type="button" className="filter-button" title="Set the times of many old days at once" onClick={() => setBulk(true)}><ListChecks size={15} /> Set times for many</button>}
          {can.export && <button type="button" className="filter-button" disabled={busy} onClick={download}><Download size={15} /> Download sheet</button>}
          {can.tap && <button type="button" className="button primary" onClick={() => setTapping(true)}><Clock size={16} /> Mark in / out</button>}
        </div>
      </div>

      <div className="panel col-filters">
        <div className="col-presets" role="group" aria-label="Period">
          {ps.map(([label, f, t]) => <button key={label} type="button" className={active === label ? 'on' : ''} onClick={() => go({ from: f, to: t })}>{label}</button>)}
        </div>
        <div className="col-controls">
          <label>From<DateInput type="date" value={r.from} max={r.today} onChange={(e) => e.target.value && go({ from: e.target.value, to: e.target.value > r.to ? e.target.value : r.to })} /></label>
          <label>To<DateInput type="date" value={r.to} min={r.from} max={r.today} onChange={(e) => e.target.value && go({ to: e.target.value })} /></label>
          {isSuper && <label>Branch<select value={r.branchId ?? ''} onChange={(e) => go({ branch: e.target.value, emp: '' })}><option value="">All branches</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>}
          <label>Employee<select value={r.userId ?? ''} onChange={(e) => go({ emp: e.target.value })}><option value="">Everyone</option>{r.employees.map((e) => <option key={e.userId} value={e.userId}>{e.name} ({e.empCode})</option>)}</select></label>
          <form onSubmit={(e) => { e.preventDefault(); go({ q: search.trim() }) }}><label>Search<input value={search} placeholder="Name, code, department…" onChange={(e) => setSearch(e.target.value)} onBlur={() => search.trim() !== r.q && go({ q: search.trim() })} /></label></form>
        </div>
        {r.from !== r.to && r.rows.length > 0 && daysIn(r.from, r.to) > 62 && <p className="section-hint">At most 62 days at a time: shown up to {fmtDay(r.to)}.</p>}
      </div>

      <div className="table-summary">
        <Stat value={s.employees} label={`Employee${s.employees === 1 ? '' : 's'}${single ? '' : ` · ${s.days} days`}`} />
        <Stat value={s.present} tone="text-green" label="Present (days)" />
        <Stat value={s.absent} tone={s.absent ? 'text-red' : ''} label="Absent (days)" />
        <Stat value={s.onLeave} label="On leave (days)" />
        <TimeStat days={s.late} mins={s.lateMins} tone="text-red" label="Late check-in" />
        <TimeStat days={s.earlyOut} mins={s.earlyOutMins} tone="text-red" label="Early check-out" />
        <TimeStat days={s.earlyIn} mins={s.earlyInMins} tone="text-green" label="Came early" />
        <TimeStat days={s.overtime} mins={s.overtimeMins} tone="text-green" label="Overtime" />
        <Stat value={s.deductionMins ? duration(s.deductionMins) : '0 min'} tone={s.deductionMins ? 'text-red' : ''} label="Time deducted (late in + early out)" />
        <Stat value={s.workedMins ? duration(s.workedMins) : '0 min'} label="Time worked" />
      </div>

      <div className="panel table-panel">
        <div className="panel-header"><div><h2>Day by day</h2><span>{r.rows.length ? `${r.rows.length} employee-day${r.rows.length === 1 ? '' : 's'}, newest first.` : 'Nothing to show.'} Point at a status for the details.</span></div></div>
        <div className="table-scroll">
          <table>
            <thead><tr><th>Date</th><th>Employee</th>{multiBranch && <th>Branch</th>}<th>Shift</th><th>In</th><th>Out</th><th>Late / early</th><th>Worked</th><th>Deducted</th><th>Status</th><th>Where</th><th style={{ textAlign: 'right' }}>Actions</th></tr></thead>
            <tbody>
              {rows.map((x) => {
                const t = x.info.timing
                const notes = [x.holiday, x.presentReason && `Marked present: ${x.presentReason}`, x.editReason && `Times edited${x.editedByName ? ` by ${x.editedByName}` : ''}: ${x.editReason}`, ...x.shortLeaves.map(slNote)].filter(Boolean).join(' · ')
                const mayPresent = can.present && !x.checkIn && !x.markedPresent && (x.info.type === 'Absent' || x.info.tone === 'leave' || x.info.type === 'Not In Yet')
                return (
                  <tr key={`${x.userId}-${x.day}`}>
                    <td style={{ whiteSpace: 'nowrap' }}>{fmtDay(x.day)}</td>
                    <td><button type="button" className="link-button" style={{ fontWeight: 700, textAlign: 'left' }} title="Month, totals and download" onClick={() => setCalendar({ userId: x.userId, name: x.name })}>{x.name}</button><small>{x.empCode}{x.department ? ` · ${x.department}` : ''}</small></td>
                    {multiBranch && <td>{x.branch}</td>}
                    <td style={{ whiteSpace: 'nowrap' }}>{formatShift(x.shift)}{x.shift.custom && <small>Special shift</small>}{x.shift.season && <small title="Season timing">{x.shift.season} timing</small>}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{x.checkIn ? <><strong>{ampm(x.checkIn)}</strong><small>{SOURCE[x.inSource ?? ''] ?? ''}</small></> : '—'}
                      {x.remarks.in && <small title="Their remark with the check-in" style={{ whiteSpace: 'normal', maxWidth: 180, color: '#b45309' }}>“{x.remarks.in}”</small>}
                      {(x.breakOut || x.breakIn) && <small title="Free time in the shift: checked out for it, and in again after it" style={{ color: '#7c3aed' }}>Free time: out {x.breakOut ? ampm(x.breakOut) : '—'}, back {x.breakIn ? ampm(x.breakIn) : x.info.type === 'On Free Time' ? 'not yet' : '—'}</small>}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{x.checkOut ? <><strong>{ampm(x.checkOut)}</strong><small>{SOURCE[x.outSource ?? ''] ?? ''}</small></> : '—'}
                      {x.remarks.out && <small title="Their remark with the check-out" style={{ whiteSpace: 'normal', maxWidth: 180, color: '#b45309' }}>“{x.remarks.out}”</small>}
                      {(x.remarks.breakOut || x.remarks.breakIn) && <small title="Their remarks with the free-time taps" style={{ whiteSpace: 'normal', maxWidth: 180, color: '#7c3aed' }}>Free time: {[x.remarks.breakOut, x.remarks.breakIn].filter(Boolean).map((t) => `“${t}”`).join(' · ')}</small>}</td>
                    <td style={{ fontSize: 12.5 }}>
                      {t.hasIn && <div className={t.lateMins ? 'text-red' : 'text-green'}>{inRemark(t)}</div>}
                      {breakRemark(t) && <div className="text-red">Free time: {breakRemark(t)}</div>}
                      {t.hasOut && <div className={t.earlyLeaveMins ? 'text-red' : t.overtimeMins ? 'text-green' : ''}>{outRemark(t)}</div>}
                      {!t.hasIn && '—'}
                    </td>
                    <td>{x.info.workedMins ? duration(x.info.workedMins) : '—'}{x.info.awayMins > 0 && <small>after {duration(x.info.awayMins)} short leave</small>}</td>
                    <td className={x.info.deductionMins ? 'text-red' : ''}>{x.info.deductionMins ? duration(x.info.deductionMins) : '—'}</td>
                    <td title={notes || undefined}>{x.info.type ? <Pill tone={x.info.tone}>{x.info.type}</Pill> : '—'}{x.wfh && <> <Pill tone="info">Work from Home</Pill></>}{notes && <small style={{ maxWidth: 200, whiteSpace: 'normal' }}>{notes}</small>}</td>
                    <td><Where row={x} isSuper={isSuper} /></td>
                    <td>
                      <div className="row-actions" style={{ justifyContent: 'flex-end' }}>
                        <button type="button" className="filter-button icon-only" title="Month calendar" aria-label={`Month calendar of ${x.name}`} onClick={() => setCalendar({ userId: x.userId, name: x.name })}><CalendarDays size={14} /></button>
                        {can.times && <button type="button" className="filter-button icon-only" title="Edit in / out times" aria-label={`Edit times of ${x.name} on ${x.day}`} onClick={() => setEditing(x)}><Pencil size={14} /></button>}
                        {mayPresent && <button type="button" className="filter-button" title="Mark present (with a remark)" onClick={() => setPresenting({ row: x, undo: false })}><UserCheck size={14} /> Present</button>}
                        {can.present && x.markedPresent && <button type="button" className="filter-button icon-only" title="Take back “marked present”" aria-label="Undo marked present" onClick={() => setPresenting({ row: x, undo: true })}><Undo2 size={14} /></button>}
                      </div>
                    </td>
                  </tr>
                )
              })}
              {!r.rows.length && <tr><td colSpan={multiBranch ? 12 : 11} style={{ textAlign: 'center', padding: 28, color: '#8b98aa' }}>{r.employees.length ? 'No employee matches the filters.' : 'No employees yet. Add them on the Employees page.'}</td></tr>}
            </tbody>
          </table>
        </div>
        {r.rows.length > shown && <div style={{ padding: 12, textAlign: 'center' }}><button type="button" className="filter-button" onClick={() => setShown((n) => n + PAGE)}>Show {Math.min(PAGE, r.rows.length - shown)} more of {r.rows.length - shown}</button></div>}
      </div>

      {pastDay && <PastDay employees={r.employees} today={r.today} onClose={() => setPastDay(false)} onPick={(row) => { setPastDay(false); setEditing(row) }} />}
      {editing && <EditTimes row={editing} isSuper={isSuper} seasons={r.rules?.seasons ?? []} onClose={() => setEditing(null)} onDone={(m) => { setEditing(null); notify(m); router.refresh() }} />}
      {presenting && <MarkPresent row={presenting.row} undo={presenting.undo} canApprove={can.approve} onClose={() => setPresenting(null)} onDone={(m) => { setPresenting(null); notify(m); router.refresh() }} />}
      {calendar && <MonthCalendar userId={calendar.userId} name={calendar.name} start={r.to.slice(0, 7)} canExport={can.export} edit={can.times ? { isSuper, seasons: r.rules?.seasons ?? [], onChanged: (m) => { notify(m); router.refresh() } } : undefined} onClose={() => setCalendar(null)} />}
      {core.length > 0 && (
        <div className="panel" style={{ padding: 14, marginTop: 14 }}>
          <div className="panel-header" style={{ padding: 0, marginBottom: 8 }}><div><h2>Under admin · today</h2><span>Employees head office looks after: only whether they are in today ({core.filter((c) => c.present).length} of {core.length}).</span></div></div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {core.map((c) => <span key={c.userId} className={`status-badge ${c.present ? 'status-green' : 'status-amber'}`} title={c.empCode}>{c.name} · {c.present ? 'Present today' : 'Not in yet'}</span>)}
          </div>
        </div>
      )}
      {seasons && r.rules && <SeasonsForm rules={r.rules} employees={r.employees} isSuper={isSuper} canUpdateStaff={!!can.update} today={r.today} onClose={() => setSeasons(false)} onChanged={() => router.refresh()} />}
      {bulk && <BulkTimes employees={r.employees} from={r.from} to={r.to} today={r.today} isSuper={isSuper} onClose={() => setBulk(false)} onDone={(m) => { setBulk(false); notify(m); router.refresh() }} />}
      {rules && r.rules && <RulesForm rules={r.rules} isSuper={isSuper} can={can} onClose={() => setRules(false)} onChanged={() => router.refresh()} />}
      {tapping && <ManualTap employees={r.employees} onClose={() => setTapping(false)} onDone={(m) => { setTapping(false); notify(m); router.refresh() }} />}
    </section>
  )
}

const daysIn = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000) + 1

/** Where they checked in / out: the location; a check-in / out from their own phone also its picture (the tablet keeps none).
 *  Photos are only shown to super admin (a "View" button opens a modal); HR and others see no photos. */
function Where({ row: x, isSuper }: { row: AttRow; isSuper: boolean }) {
  const [viewing, setViewing] = useState<{ src: string; label: string } | null>(null)
  const bits: React.ReactNode[] = []
  if (isSuper) {
    if (x.inPhotoId) bits.push(<button key="ip" type="button" className="filter-button" style={{ fontSize: 11, padding: '2px 7px' }} title="Picture at check-in (phone)" onClick={() => setViewing({ src: `/hr-photos/${x.inPhotoId}`, label: `${x.name} · check-in · ${fmtDay(x.day)}` })}>View in</button>)
    if (x.breakOutPhotoId) bits.push(<button key="bop" type="button" className="filter-button" style={{ fontSize: 11, padding: '2px 7px' }} title="Picture when checking out for the free time (phone)" onClick={() => setViewing({ src: `/hr-photos/${x.breakOutPhotoId}`, label: `${x.name} · out for free time · ${fmtDay(x.day)}` })}>View free-time out</button>)
    if (x.breakInPhotoId) bits.push(<button key="bip" type="button" className="filter-button" style={{ fontSize: 11, padding: '2px 7px' }} title="Picture when checking in after the free time (phone)" onClick={() => setViewing({ src: `/hr-photos/${x.breakInPhotoId}`, label: `${x.name} · back from free time · ${fmtDay(x.day)}` })}>View free-time back</button>)
    if (x.outPhotoId) bits.push(<button key="op" type="button" className="filter-button" style={{ fontSize: 11, padding: '2px 7px' }} title="Picture at check-out (phone)" onClick={() => setViewing({ src: `/hr-photos/${x.outPhotoId}`, label: `${x.name} · check-out · ${fmtDay(x.day)}` })}>View out</button>)
    x.shortLeaves.forEach((sl, i) => { if (sl.backPhotoId) bits.push(<button key={`sl${i}`} type="button" className="filter-button" style={{ fontSize: 11, padding: '2px 7px', borderColor: '#a78bfa' }} title={`Back from short leave at ${ampm(sl.back)} (picture)`} onClick={() => setViewing({ src: `/hr-photos/${sl.backPhotoId}`, label: `${x.name} · back from short leave · ${ampm(sl.back)}` })}>View back</button>) })
  }
  if (x.wfh) bits.push(<span key="wfh" style={{ fontSize: 11, fontWeight: 700, color: '#6366f1', display: 'inline-flex', gap: 2, alignItems: 'center' }}><Home size={12} />WFH</span>)
  if (x.inLoc) bits.push(<a key="il" href={mapUrl(x.inLoc)} target="_blank" rel="noreferrer noopener" title="Where they checked in" style={{ fontSize: 12, display: 'inline-flex', gap: 2, alignItems: 'center' }}><MapPin size={12} />In</a>)
  if (x.breakOutLoc) bits.push(<a key="bol" href={mapUrl(x.breakOutLoc)} target="_blank" rel="noreferrer noopener" title="Where they checked out for the free time" style={{ fontSize: 12, display: 'inline-flex', gap: 2, alignItems: 'center' }}><MapPin size={12} />Free out</a>)
  if (x.breakInLoc) bits.push(<a key="bil" href={mapUrl(x.breakInLoc)} target="_blank" rel="noreferrer noopener" title="Where they checked in after the free time" style={{ fontSize: 12, display: 'inline-flex', gap: 2, alignItems: 'center' }}><MapPin size={12} />Free back</a>)
  if (x.outLoc) bits.push(<a key="ol" href={mapUrl(x.outLoc)} target="_blank" rel="noreferrer noopener" title="Where they checked out" style={{ fontSize: 12, display: 'inline-flex', gap: 2, alignItems: 'center' }}><MapPin size={12} />Out</a>)
  return <>
    {bits.length ? <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>{bits}</div> : <span style={{ color: '#94a3b8' }}>—</span>}
    {viewing && <Modal title={viewing.label} onClose={() => setViewing(null)}><img src={viewing.src} alt={viewing.label} style={{ width: '100%', maxHeight: '70vh', objectFit: 'contain', borderRadius: 8 }} /></Modal>}
  </>
}

function EditTimes({ row, isSuper, seasons = [], onClose, onDone }: { row: AttRow; isSuper: boolean; seasons?: SeasonRow[]; onClose: () => void; onDone: (m: string) => void }) {
  const [inT, setIn] = useState(row.checkIn ?? '')
  const [outT, setOut] = useState(row.checkOut ?? '')
  const freeTime = !!(row.shift.breakStart || row.breakOut || row.breakIn)
  const [bOut, setBOut] = useState(row.breakOut ?? '')
  const [bIn, setBIn] = useState(row.breakIn ?? '')
  const [reason, setReason] = useState('')
  const [err, setErr] = useState('')
  const [sure, setSure] = useState(false)
  const [busy, start] = useTransition()
  // head office may leave the remark out; anyone else given "Edit in / out times" writes why
  const needReason = !isSuper
  const save = () => start(async () => {
    setErr('')
    const res = await editTimesAction({ userId: row.userId, day: row.day, checkIn: inT || null, checkOut: outT || null, ...(freeTime ? { breakOut: bOut || null, breakIn: bIn || null } : {}), reason: reason.trim() || null })
    if (!res.ok) setErr(res.error)
    else onDone(`${row.name}, ${fmtDay(row.day)}: ${inT || outT ? `in ${ampm(inT) || '—'}, out ${ampm(outT) || '—'}` : 'times cleared'}.`)
  })
  const del = () => start(async () => {
    setErr('')
    const res = await deleteDayAction({ userId: row.userId, day: row.day })
    if (!res.ok) setErr(res.error)
    else onDone(`${row.name}, ${fmtDay(row.day)}: record deleted.`)
  })
  const hasRecord = !!(row.checkIn || row.checkOut || row.markedPresent)
  return (
    <Modal title={`Edit times · ${row.name}`} onClose={onClose}>
      <p className="section-hint" style={{ marginTop: 0 }}>{fmtDay(row.day)} · shift {formatShift(row.shift)}{row.shift.season ? ` (${row.shift.season} timing)` : ''}. The change{needReason ? ' and your remark are' : ' is'} kept in the logs. Leave both empty to clear the times.</p>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 }} role="group" aria-label="Preset times">
        <small className="section-hint">Fill in:</small>
        <button type="button" className="filter-button" onClick={() => { setIn(`${row.shift.start}:00`); setOut(`${row.shift.end}:00`); if (freeTime) { setBOut(row.shift.breakStart ? `${row.shift.breakStart}:00` : ''); setBIn(row.shift.breakEnd ? `${row.shift.breakEnd}:00` : '') } }}>Shift time ({formatShift(row.shift)})</button>
        <button type="button" className="filter-button" onClick={() => setIn(`${row.shift.start}:00`)}>In at shift start</button>
        <button type="button" className="filter-button" onClick={() => setOut(`${row.shift.end}:00`)}>Out at shift end</button>
        {seasons.filter((x) => x.shiftStart !== row.shift.start || x.shiftEnd !== row.shift.end).map((x) => (
          <button key={x.id} type="button" className="filter-button" title={`${x.name} timing`} onClick={() => { setIn(`${x.shiftStart}:00`); setOut(`${x.shiftEnd}:00`) }}>{x.name} ({formatShift({ start: x.shiftStart, end: x.shiftEnd })})</button>
        ))}
        <button type="button" className="filter-button" onClick={() => { setIn(''); setOut(''); setBOut(''); setBIn('') }}>Clear</button>
      </div>
      <p className="section-hint" style={{ margin: '0 0 6px' }}>Or type the times yourself below.</p>
      <div className="wl-form">
        <label>Check-in<input type="time" step={1} value={inT} onChange={(e) => setIn(e.target.value)} /></label>
        <label>Check-out<input type="time" step={1} value={outT} onChange={(e) => setOut(e.target.value)} /></label>
        {freeTime && <>
          <label>Out for free time<input type="time" step={1} value={bOut} onChange={(e) => setBOut(e.target.value)} /></label>
          <label>Back from free time<input type="time" step={1} value={bIn} onChange={(e) => setBIn(e.target.value)} /></label>
        </>}
        <label className="wide">Remark (why){needReason ? <span className="required-mark">*</span> : <small> (optional)</small>}<textarea rows={3} value={reason} maxLength={500} placeholder="e.g. Card reader was off; came in at 9:10 (seen by the branch manager)" onChange={(e) => setReason(e.target.value)} /></label>
      </div>
      <Err msg={err} />
      <div className="modal-actions" style={{ justifyContent: 'space-between' }}>
        <div>{isSuper && hasRecord && (sure
          ? <button type="button" className="button danger" disabled={busy} onClick={del}><Trash2 size={14} /> Yes, delete this day's record</button>
          : <button type="button" className="filter-button" disabled={busy} onClick={() => setSure(true)}><Trash2 size={14} /> Delete record</button>)}</div>
        <div style={{ display: 'flex', gap: 8 }}><button type="button" className="filter-button" onClick={onClose}>Cancel</button><button type="button" className="button primary" disabled={busy || (needReason && reason.trim().length < 3)} onClick={save}>{busy ? 'Saving…' : 'Save times'}</button></div>
      </div>
    </Modal>
  )
}

function MarkPresent({ row, undo, canApprove, onClose, onDone }: { row: AttRow; undo: boolean; canApprove: boolean; onClose: () => void; onDone: (m: string) => void }) {
  const [reason, setReason] = useState('')
  const [err, setErr] = useState('')
  const [busy, start] = useTransition()
  const onLeave = row.info.tone === 'leave'
  const save = () => start(async () => {
    setErr('')
    const res = await markPresentAction({ userId: row.userId, day: row.day, reason, undo })
    if (!res.ok) setErr(res.error)
    else onDone(undo ? `${row.name}, ${fmtDay(row.day)}: no longer marked present.` : `${row.name} marked present on ${fmtDay(row.day)}${res.data?.leaveChanged ? '; the leave was shortened by that day' : ''}.`)
  })
  return (
    <Modal title={`${undo ? 'Take back “present”' : 'Mark present'} · ${row.name}`} onClose={onClose}>
      <p className="section-hint" style={{ marginTop: 0 }}>
        {fmtDay(row.day)} · now: {row.info.type || '—'}.{' '}
        {undo ? 'The day goes back to what the records say (absent, leave…).' : onLeave ? 'This day is on an approved leave: the leave is shortened by this day (it no longer counts against the balance).' : 'The day counts as present, with no check-in time.'}
        {' '}A remark saying why is required and kept.
      </p>
      {!undo && onLeave && !canApprove && <p className="text-red" style={{ fontSize: 12.5 }}>Changing a leave also needs “Approve leaves”; ask someone who has it.</p>}
      <label className="wl-form" style={{ display: 'grid', gap: 6 }}>Remark (why) *<textarea rows={3} value={reason} maxLength={500} placeholder={undo ? 'e.g. Marked by mistake' : 'e.g. Was at the client site all day (approved by the branch manager)'} onChange={(e) => setReason(e.target.value)} /></label>
      <Err msg={err} />
      <div className="modal-actions"><button type="button" className="filter-button" onClick={onClose}>Cancel</button><button type="button" className="button primary" disabled={busy || reason.trim().length < 3 || (!undo && onLeave && !canApprove)} onClick={save}>{busy ? 'Saving…' : undo ? 'Take back' : 'Mark present'}</button></div>
    </Modal>
  )
}

function ManualTap({ employees, onClose, onDone }: { employees: AttReport['employees']; onClose: () => void; onDone: (m: string) => void }) {
  const [userId, setUserId] = useState('')
  const [err, setErr] = useState('')
  const [busy, start] = useTransition()
  const RES = { IN: 'checked in', OUT: 'checked out', DONE: 'has already checked in and out today', TOO_SOON: 'was marked less than a minute ago; nothing changed', ALREADY_IN: 'is already checked in', NOT_IN: 'has not checked in yet',
    BREAK_OUT: 'checked out for the free time', BREAK_IN: 'checked in again after the free time', ON_BREAK: 'is out for the free time' } as const
  const save = () => start(async () => {
    setErr('')
    const res = await manualTapAction(userId)
    if (!res.ok) setErr(res.error)
    else onDone(`${res.data!.name} ${RES[res.data!.result]}${['IN', 'OUT', 'BREAK_OUT', 'BREAK_IN'].includes(res.data!.result) ? ` at ${ampm(res.data!.time)}` : ''}.`)
  })
  return (
    <Modal title="Mark in / out by hand" onClose={onClose}>
      <p className="section-hint" style={{ marginTop: 0 }}>For someone whose card is lost or a reader that is off: the first mark of the day is the check-in, the next one the check-out, at the time now. It is shown as “By hand”.</p>
      <label className="form-grid" style={{ display: 'grid' }}>Employee<select value={userId} onChange={(e) => setUserId(e.target.value)}><option value="">Pick…</option>{employees.map((e) => <option key={e.userId} value={e.userId}>{e.name} ({e.empCode})</option>)}</select></label>
      <Err msg={err} />
      <div className="modal-actions"><button type="button" className="filter-button" onClick={onClose}>Cancel</button><button type="button" className="button primary" disabled={busy || !userId} onClick={save}>{busy ? 'Saving…' : 'Mark now'}</button></div>
    </Modal>
  )
}

/** A short leave in words: out, back, the time away and any time past its hours. */
export const slNote = (sl: { hours: number; out: string; back: string | null; overstayMins: number; awayMins: number | null; via: string }) =>
  `Short leave${sl.via === 'phone' ? ' (own login)' : ' (tablet)'}: out ${ampm(sl.out)}, ${sl.back ? `back ${ampm(sl.back)} · ${duration(sl.awayMins ?? 0)} away${sl.overstayMins ? `, ${duration(sl.overstayMins)} over (deducted)` : ''}` : 'not back yet'}`

/** Downloads one employee's month as a detailed sheet (CSV, opens in Excel). */
export async function downloadMonth(userId: string, ym: string): Promise<string | null> {
  const res = await employeeMonthSheetAction(userId, ym)
  if (!res.ok) return res.error
  const url = URL.createObjectURL(new Blob([res.data!.csv], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a'); a.href = url; a.download = res.data!.name; document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  return null
}

function shiftYm(ym: string, n: number) { const [y, m] = ym.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + n, 1)); return d.toISOString().slice(0, 7) }

/** edit: given, a past day can be clicked to change its times (with the preset times) */
export function MonthCalendar({ userId, name, start: first, onClose, canExport = false, edit }: { userId: string; name: string; start: string; onClose: () => void; canExport?: boolean
  edit?: { isSuper: boolean; seasons: SeasonRow[]; onChanged: (m: string) => void } }) {
  const [editing, setEditing] = useState<AttRow | null>(null)
  const [dl, startDl] = useTransition()
  const [ym, setYm] = useState(first)
  const [data, setData] = useState<Month | null>(null)
  const [err, setErr] = useState('')
  const [loading, startLoad] = useTransition()
  const load = (m: string) => { setYm(m); startLoad(async () => { setErr(''); const r = await employeeMonthAction(userId, m); if (r.ok) setData(r.data as Month); else setErr(r.error) }) }
  useEffect(() => { load(first) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const label = new Date(`${ym}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })
  const lead = new Date(`${ym}-01T00:00:00Z`).getUTCDay()
  const s = data?.summary
  return (
    <Modal title={`${name} · month`} onClose={onClose} wide>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
        <button type="button" className="filter-button icon-only" aria-label="Previous month" onClick={() => load(shiftYm(ym, -1))}><ChevronLeft size={15} /></button>
        <strong>{label}{loading ? ' …' : ''}</strong>
        <div className="row-actions">
          {canExport && <button type="button" className="filter-button" disabled={dl} onClick={() => startDl(async () => { const e = await downloadMonth(userId, ym); if (e) setErr(e) })}><Download size={14} /> {dl ? 'Preparing…' : 'Download month'}</button>}
          <button type="button" className="filter-button icon-only" aria-label="Next month" onClick={() => load(shiftYm(ym, 1))}><ChevronRight size={15} /></button>
        </div>
      </div>
      <Err msg={err} />
      {data && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4 }}>
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => <div key={d} style={{ textAlign: 'center', fontSize: 11, fontWeight: 700, color: '#64748b' }}>{d}</div>)}
            {Array.from({ length: lead }, (_, i) => <div key={`e${i}`} />)}
            {data.rows.map((x) => {
              const t = TONE[x.info.tone] ?? TONE['']
              const editable = !!edit && x.day <= data.today
              return (
                <div key={x.day} role={editable ? 'button' : undefined} tabIndex={editable ? 0 : undefined} aria-label={editable ? `Edit times on ${fmtDay(x.day)}` : undefined}
                  onClick={editable ? () => setEditing(x) : undefined} onKeyDown={editable ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setEditing(x) } } : undefined}
                  title={[x.info.type || 'Upcoming', `Shift ${formatShift(x.shift)}`, x.checkIn && `In ${ampm(x.checkIn)} (${inRemark(x.info.timing)})`, x.checkOut && `Out ${ampm(x.checkOut)} (${outRemark(x.info.timing)})`, x.holiday, x.presentReason && `Present: ${x.presentReason}`].filter(Boolean).join(' | ')}
                  style={{ cursor: editable ? 'pointer' : undefined, minHeight: 74, padding: 5, borderRadius: 8, border: x.day === data.today ? '2px solid #1e1b4b' : '1px solid #e2e8f0', background: t.bg, color: t.fg, fontSize: 11, display: 'grid', alignContent: 'start', gap: 1 }}>
                  <strong style={{ fontSize: 12.5 }}>{Number(x.day.slice(8))}</strong>
                  {x.info.type && <span style={{ fontWeight: 700 }}>{x.info.type}</span>}
                  {x.wfh && <span style={{ color: '#6366f1', fontWeight: 700 }}>WFH</span>}
                  {x.checkIn && <span>In {ampm(x.checkIn)}</span>}
                  {x.checkOut && <span>Out {ampm(x.checkOut)}</span>}
                  {x.info.awayMins > 0 && <span style={{ color: '#7c3aed' }}>Short leave {duration(x.info.awayMins)}</span>}
                  {x.info.deductionMins > 0 && <span style={{ color: '#b91c1c' }}>−{duration(x.info.deductionMins)}</span>}
                </div>
              )
            })}
          </div>
          {s && <div className="table-summary" style={{ marginTop: 12 }}>
            <Stat value={s.present} tone="text-green" label="Present" /><Stat value={s.absent} tone={s.absent ? 'text-red' : ''} label="Absent" /><Stat value={s.onLeave} label="Leave" />
            <TimeStat days={s.late} mins={s.lateMins} tone="text-red" label="Late check-in" /><TimeStat days={s.earlyOut} mins={s.earlyOutMins} tone="text-red" label="Early check-out" />
            <TimeStat days={s.earlyIn} mins={s.earlyInMins} tone="text-green" label="Came early" /><TimeStat days={s.overtime} mins={s.overtimeMins} tone="text-green" label="Overtime" /><Stat value={s.deductionMins ? duration(s.deductionMins) : '0 min'} label="Deducted" /><Stat value={s.workedMins ? duration(s.workedMins) : '0 min'} label="Worked" />
          </div>}
          {edit && <p className="section-hint" style={{ marginTop: 8 }}>Click any past day to change its times.</p>}
        </>
      )}
      {editing && edit && <EditTimes row={editing} isSuper={edit.isSuper} seasons={edit.seasons} onClose={() => setEditing(null)} onDone={(m) => { setEditing(null); edit.onChanged(m); load(ym) }} />}
    </Modal>
  )
}

/** Edit past day: pick the employee and any old date, then its times open (preset or typed). */
function PastDay({ employees, today, onClose, onPick }: { employees: AttReport['employees']; today: string; onClose: () => void; onPick: (row: AttRow) => void }) {
  const [userId, setUserId] = useState('')
  const [day, setDay] = useState(today)
  const [err, setErr] = useState('')
  const [busy, start] = useTransition()
  const open = () => start(async () => {
    setErr('')
    const res = await employeeMonthAction(userId, day.slice(0, 7))
    if (!res.ok) { setErr(res.error); return }
    const row = (res.data as Month).rows.find((x) => x.day === day)
    if (!row) setErr('That day is not in this employee’s attendance (before joining, or after leaving)')
    else onPick(row)
  })
  return (
    <Modal title="Edit a past day" onClose={onClose}>
      <p className="section-hint" style={{ marginTop: 0 }}>Pick the employee and the date. Then fill the times with a preset (shift or season time) or type them.</p>
      <div className="wl-form">
        <label>Employee<select value={userId} onChange={(e) => setUserId(e.target.value)}><option value="">Pick…</option>{employees.map((e) => <option key={e.userId} value={e.userId}>{e.name} ({e.empCode})</option>)}</select></label>
        <label>Date<DateInput type="date" value={day} max={today} onChange={(e) => setDay(e.target.value)} /></label>
      </div>
      <Err msg={err} />
      <div className="modal-actions"><button type="button" className="filter-button" onClick={onClose}>Cancel</button><button type="button" className="button primary" disabled={busy || !userId || !day || day > today} onClick={open}>{busy ? 'Opening…' : 'Open'}</button></div>
    </Modal>
  )
}

function RulesForm({ rules, isSuper, can, onClose, onChanged }: { rules: NonNullable<AttReport['rules']>; isSuper: boolean; can: Can; onClose: () => void; onChanged: () => void }) {
  const [off, setOff] = useState<number[]>(rules.weeklyOff)
  const [leaves, setLeaves] = useState(String(rules.paidLeavesYear))
  const [shortH, setShortH] = useState(String(rules.shortLeaveHours ?? 2))
  const [grace, setGrace] = useState(String(rules.graceMins))
  const [hDay, setHDay] = useState('')
  const [hName, setHName] = useState('')
  const [every, setEvery] = useState(false)
  const [err, setErr] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, start] = useTransition()
  const save = () => start(async () => {
    setErr(''); setMsg('')
    const res = await saveHrRulesAction({ branchId: rules.branchId, ...(can.plan ? { weeklyOff: off, graceMins: Number(grace) } : {}), ...(can.leave ? { paidLeavesYear: Number(leaves), shortLeaveHours: Number(shortH) } : {}) })
    if (!res.ok) setErr(res.error); else { setMsg('Saved.'); onChanged() }
  })
  const add = () => start(async () => {
    setErr(''); setMsg('')
    const res = await addHolidayAction({ branchId: rules.branchId, day: hDay, name: hName, everyBranch: every })
    if (!res.ok) setErr(res.error); else { setHDay(''); setHName(''); setMsg('Holiday added.'); onChanged() }
  })
  const remove = (id: string) => start(async () => {
    setErr(''); setMsg('')
    const res = await deleteHolidayAction(id)
    if (!res.ok) setErr(res.error); else { setMsg('Holiday removed.'); onChanged() }
  })
  return (
    <Modal title="HR rules & holidays" onClose={onClose} wide>
      <div style={{ display: 'grid', gap: 16 }}>
        {can.plan && <div>
          <strong>Weekly off</strong>
          <p className="section-hint" style={{ margin: '2px 0 6px' }}>These days are never counted as absent and are left out of leave days.</p>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            {WEEKDAY_NAMES.map((d, i) => <label key={d} style={{ display: 'inline-flex', gap: 5, alignItems: 'center' }}><input type="checkbox" checked={off.includes(i)} onChange={(e) => setOff((o) => (e.target.checked ? [...o, i] : o.filter((x) => x !== i)))} />{d}</label>)}
          </div>
        </div>}
        {can.plan && <label style={{ display: 'grid', gap: 4, maxWidth: 320 }}><strong>Grace minutes for a late check-in</strong><input type="number" min={0} max={120} step={1} value={grace} onChange={(e) => setGrace(e.target.value)} /><small className="section-hint">A check-in at most this late is On time (no late minutes, no time deducted). Later than that, the whole delay counts. 0 = to the minute.</small></label>}
        {can.leave && <label style={{ display: 'grid', gap: 4, maxWidth: 260 }}><strong>Paid leaves a year</strong><input type="number" min={0} max={365} step={0.5} value={leaves} onChange={(e) => setLeaves(e.target.value)} /><small className="section-hint">For every employee of the branch, unless an employee has their own number.</small></label>}
        {can.leave && <label style={{ display: 'grid', gap: 4, maxWidth: 260 }}><strong>Short leave hours a month</strong><input type="number" min={0} max={24} step={0.5} value={shortH} onChange={(e) => setShortH(e.target.value)} /><small className="section-hint">Taken at the branch tablet, 1 or 2 hours at a time; an employee’s own hours (their Leaves tab) win.</small></label>}
        {(can.plan || can.leave) && <div><button type="button" className="button primary" disabled={busy} onClick={save}>Save rules</button></div>}
        {can.plan && <BranchGeo rules={rules} onChanged={onChanged} />}
        {isSuper && <ResetAttendance rules={rules} onChanged={onChanged} />}
        {can.plan && <div>
          <strong>Holidays this year</strong>
          <ul style={{ listStyle: 'none', padding: 0, margin: '6px 0', display: 'grid', gap: 4 }}>
            {rules.holidays.map((h) => (
              <li key={h.id} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <span style={{ minWidth: 150 }}>{fmtDay(h.day)}</span><strong>{h.name}</strong>{h.everyBranch && <small className="section-hint">every branch</small>}
                {(!h.everyBranch || isSuper) && <button type="button" className="filter-button icon-only" aria-label={`Remove ${h.name}`} disabled={busy} onClick={() => remove(h.id)}><Trash2 size={13} /></button>}
              </li>
            ))}
            {!rules.holidays.length && <li className="section-hint">None yet.</li>}
          </ul>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end' }}>
            <label>Day<DateInput type="date" value={hDay} onChange={(e) => setHDay(e.target.value)} /></label>
            <label>Name<input value={hName} maxLength={80} placeholder="e.g. Diwali" onChange={(e) => setHName(e.target.value)} /></label>
            {isSuper && <label style={{ display: 'inline-flex', gap: 5, alignItems: 'center' }}><input type="checkbox" checked={every} onChange={(e) => setEvery(e.target.checked)} />Every branch</label>}
            <button type="button" className="filter-button" disabled={busy || !hDay || !hName.trim()} onClick={add}>Add holiday</button>
          </div>
        </div>}
        <Err msg={err} />{msg && <p className="text-green" style={{ fontSize: 12.5, margin: 0 }}>{msg}</p>}
      </div>
    </Modal>
  )
}

/**
 * Head office: start the branch's attendance afresh from a day. Records before it are deleted; days before it are not
 * counted (not absent, not cut from pay). Typing RESET confirms.
 */
function ResetAttendance({ rules, onChanged }: { rules: NonNullable<AttReport['rules']>; onChanged: () => void }) {
  const [from, setFrom] = useState('')
  const [word, setWord] = useState('')
  const [err, setErr] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, start] = useTransition()
  const go = (undo: boolean) => start(async () => {
    setErr(''); setMsg('')
    const res = await resetAttendanceAction({ branchId: rules.branchId, from: undo ? null : from, confirm: word })
    if (!res.ok) return setErr(res.error ?? 'Could not reset')
    setWord('')
    setMsg(undo ? 'The start day is taken off: earlier days count again (deleted records do not come back).'
      : `Attendance of ${res.data?.branch} starts from ${fmtDay(res.data?.from ?? from)}: ${res.data?.deleted ?? 0} earlier records deleted.`)
    onChanged()
  })
  return (
    <div style={{ display: 'grid', gap: 6, border: '1px solid #fecaca', borderRadius: 10, padding: 12 }}>
      <strong className="text-red">Reset attendance (head office)</strong>
      <p className="section-hint" style={{ margin: 0, whiteSpace: 'normal' }}>Start this branch’s attendance afresh, e.g. from 1 December. Every check-in / check-out record before that day is deleted for good (records ON that day stay: to wipe today too, use “Everything so far”) and waiting corrections are closed; days before it are not counted anywhere (not absent, not cut from pay). Leaves, salaries and payslips already made stay.
        {rules.attendanceFrom && <> Now counted from <strong>{fmtDay(rules.attendanceFrom)}</strong>.</>}</p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end' }}>
        <label style={{ display: 'grid', gap: 3 }}>Start from<DateInput type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <button type="button" className="filter-button" onClick={() => setFrom(new Date(Date.now() + 330 * 60_000 + 86_400_000).toISOString().slice(0, 10))}>Everything so far (today too)</button>
        <label style={{ display: 'grid', gap: 3 }}>Type RESET<input value={word} placeholder="RESET" onChange={(e) => setWord(e.target.value)} style={{ width: 110 }} /></label>
        <button type="button" className="button primary" style={{ background: '#b91c1c' }} disabled={busy || !from || word.trim().toUpperCase() !== 'RESET'} onClick={() => go(false)}>Reset attendance</button>
        {rules.attendanceFrom && <button type="button" className="filter-button" disabled={busy} onClick={() => go(true)}>Count earlier days again</button>}
      </div>
      <Err msg={err} />{msg && <p className="text-green" style={{ fontSize: 12.5, margin: 0 }}>{msg}</p>}
    </div>
  )
}

/**
 * The branch's location for confirming card taps from the phone: a card tap counts only once the employee confirms it
 * within 15 minutes from inside this radius. Not set: card taps need no confirming. Face check-ins never need it.
 */
function BranchGeo({ rules, onChanged }: { rules: NonNullable<AttReport['rules']>; onChanged: () => void }) {
  const [lat, setLat] = useState(rules.geo ? String(rules.geo.lat) : '')
  const [lng, setLng] = useState(rules.geo ? String(rules.geo.lng) : '')
  const [radius, setRadius] = useState(String(rules.geo?.radiusM ?? 150))
  const [err, setErr] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, start] = useTransition()
  const [locating, setLocating] = useState(false)
  const here = () => {
    setErr('')
    if (!navigator.geolocation) return setErr('This browser cannot give a location: type the latitude and longitude')
    setLocating(true)
    navigator.geolocation.getCurrentPosition(
      (p) => { setLocating(false); setLat(p.coords.latitude.toFixed(6)); setLng(p.coords.longitude.toFixed(6)); setMsg(`Location found (accurate to about ${Math.round(p.coords.accuracy)} m): save to keep it.`) },
      () => { setLocating(false); setErr('Could not get this device’s location: allow location for this site, or type it') },
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 },
    )
  }
  const save = (clear: boolean) => start(async () => {
    setErr(''); setMsg('')
    const res = await saveBranchGeoAction({ branchId: rules.branchId, lat: clear || !lat.trim() ? null : Number(lat), lng: clear || !lng.trim() ? null : Number(lng), radiusM: Number(radius) })
    if (!res.ok) return setErr(res.error ?? 'Could not save')
    if (clear) { setLat(''); setLng('') }
    setMsg(clear ? 'Location cleared: card taps need no confirming.' : 'Branch location saved.'); onChanged()
  })
  return (
    <div style={{ display: 'grid', gap: 6 }}>
      <strong>Branch location (card taps confirmed from the phone)</strong>
      <p className="section-hint" style={{ margin: 0 }}>When it is set, a card tap counts only once the employee taps “I am at the branch” in My HR on their phone within 15 minutes, inside this radius; otherwise the day shows “Location not confirmed” for HR to decide. Face check-ins on the branch tablet need nothing more. Best set from a phone or laptop standing inside the branch.</p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end' }}>
        <label style={{ display: 'grid', gap: 3 }}>Latitude<input inputMode="decimal" value={lat} placeholder="30.7046" onChange={(e) => setLat(e.target.value)} style={{ width: 130 }} /></label>
        <label style={{ display: 'grid', gap: 3 }}>Longitude<input inputMode="decimal" value={lng} placeholder="76.7179" onChange={(e) => setLng(e.target.value)} style={{ width: 130 }} /></label>
        <label style={{ display: 'grid', gap: 3 }}>Radius (metres)<input type="number" min={30} max={2000} step={10} value={radius} onChange={(e) => setRadius(e.target.value)} style={{ width: 110 }} /></label>
        <button type="button" className="filter-button" disabled={locating || busy} onClick={here}>{locating ? 'Finding…' : 'Use this device’s location'}</button>
        <button type="button" className="button primary" disabled={busy || !lat.trim() || !lng.trim()} onClick={() => save(false)}>Save location</button>
        {rules.geo && <button type="button" className="filter-button" disabled={busy} onClick={() => save(true)}>Clear</button>}
      </div>
      {lat && lng && <a className="link-button" style={{ fontSize: 12 }} href={`https://www.google.com/maps?q=${encodeURIComponent(lat)},${encodeURIComponent(lng)}`} target="_blank" rel="noreferrer">Check it on the map</a>}
      <Err msg={err} />{msg && <p className="text-green" style={{ fontSize: 12.5, margin: 0 }}>{msg}</p>}
    </div>
  )
}

/** A card for one kind of timing: the total time big, and on how many days under it ("1h 20m" · "Late check-in · 3 days"). */
function TimeStat({ days, mins, label, tone }: { days: number; mins: number; label: string; tone: string }) {
  return <Stat value={mins ? duration(mins) : '0 min'} tone={mins ? tone : ''} label={`${label} · ${days} day${days === 1 ? '' : 's'}`} />
}
