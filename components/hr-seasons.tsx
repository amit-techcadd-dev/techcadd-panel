'use client'
// Staff Attendance, two admin tools: season timings (the office hours that change with the season, set once and used
// every year) and setting the times of many old days at once (each day's shift time, or times typed in).
import { useState, useTransition } from 'react'
import { Pencil, Trash2 } from 'lucide-react'
import { bulkSetTimesAction, deleteSeasonAction, saveSeasonAction, setFollowSeasonAction } from '@/app/hr-attendance-actions'
import { DateInput } from '@/components/date-input'
import { Err, Modal } from '@/components/modal'
import type { AttReport } from '@/modules/hr/attendance'
import { formatShift, inSeason, mdText } from '@/modules/hr/days'
import type { SeasonRow } from '@/modules/hr/seasons'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const DAYS_IN = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
const pad = (n: number) => String(n).padStart(2, '0')

/** A day and month ("MM-DD") picked with two lists. */
function MonthDay({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const m = Number(value.slice(0, 2)) || 1, d = Number(value.slice(3)) || 1
  const set = (mm: number, dd: number) => onChange(`${pad(mm)}-${pad(Math.min(dd, DAYS_IN[mm - 1]))}`)
  return (
    <label>{label}
      <span style={{ display: 'flex', gap: 6 }}>
        <select aria-label={`${label}: day`} value={d} onChange={(e) => set(m, Number(e.target.value))}>{Array.from({ length: DAYS_IN[m - 1] }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}</select>
        <select aria-label={`${label}: month`} value={m} onChange={(e) => set(Number(e.target.value), d)}>{MONTHS.map((x, i) => <option key={x} value={i + 1}>{x}</option>)}</select>
      </span>
    </label>
  )
}

const EMPTY = { id: '', name: '', fromMd: '04-01', toMd: '10-31', shiftStart: '09:00', shiftEnd: '18:00', breakStart: '', breakEnd: '', everyBranch: false }

/** Season timings: the list, a form to add or change one, and who follows them. */
export function SeasonsForm({ rules, employees, isSuper, canUpdateStaff, today, onClose, onChanged }: {
  rules: NonNullable<AttReport['rules']>; employees: AttReport['employees']; isSuper: boolean; canUpdateStaff: boolean; today: string; onClose: () => void; onChanged: () => void
}) {
  const [f, setF] = useState(EMPTY)
  const [err, setErr] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, start] = useTransition()
  const emps = employees.filter((e) => e.branchId === rules.branchId)
  const [follow, setFollow] = useState<Set<string>>(() => new Set(emps.filter((e) => e.followSeason !== false).map((e) => e.userId)))
  const nowSeason = rules.seasons.find((s) => s.branchId === rules.branchId && inSeason(today, s)) ?? rules.seasons.find((s) => s.everyBranch && inSeason(today, s))

  const edit = (s: SeasonRow) => { setErr(''); setMsg(''); setF({ id: s.id, name: s.name, fromMd: s.fromMd, toMd: s.toMd, shiftStart: s.shiftStart, shiftEnd: s.shiftEnd, breakStart: s.breakStart ?? '', breakEnd: s.breakEnd ?? '', everyBranch: s.everyBranch }) }
  const save = () => start(async () => {
    setErr(''); setMsg('')
    const res = await saveSeasonAction({ id: f.id || null, branchId: rules.branchId, everyBranch: f.everyBranch, name: f.name, fromMd: f.fromMd, toMd: f.toMd, shiftStart: f.shiftStart, shiftEnd: f.shiftEnd, breakStart: f.breakStart || null, breakEnd: f.breakEnd || null })
    if (!res.ok) setErr(res.error); else { setMsg(f.id ? 'Season changed.' : 'Season added.'); setF(EMPTY); onChanged() }
  })
  const remove = (s: SeasonRow) => start(async () => {
    setErr(''); setMsg('')
    const res = await deleteSeasonAction(s.id)
    if (!res.ok) setErr(res.error); else { setMsg(`${s.name} removed.`); if (f.id === s.id) setF(EMPTY); onChanged() }
  })
  const saveFollow = () => start(async () => {
    setErr(''); setMsg('')
    const on = emps.filter((e) => follow.has(e.userId)).map((e) => e.userId), off = emps.filter((e) => !follow.has(e.userId)).map((e) => e.userId)
    for (const [ids, v] of [[on, true], [off, false]] as const) {
      if (!ids.length) continue
      const res = await setFollowSeasonAction({ userIds: ids, follow: v })
      if (!res.ok) { setErr(res.error); return }
    }
    setMsg('Saved who follows season timings.'); onChanged()
  })
  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value })

  return (
    <Modal title="Season timings" onClose={onClose} wide>
      <div style={{ display: 'grid', gap: 16 }}>
        <p className="section-hint" style={{ margin: 0 }}>
          Office hours that change with the season, e.g. summer 9:00 AM – 6:00 PM from 1 April and winter 9:30 AM – 5:30 PM from 1 November. Set each season once; it repeats every year.
          On those days late, early and worked time count against the season’s hours for everyone who follows season timings. A special-day shift still wins.
          {nowSeason ? <> Today: <strong>{nowSeason.name}</strong> ({formatShift({ start: nowSeason.shiftStart, end: nowSeason.shiftEnd, breakStart: nowSeason.breakStart, breakEnd: nowSeason.breakEnd })}).</> : ' Today: no season, so each employee’s own shift.'}
        </p>

        <div>
          <strong>Seasons</strong>
          <ul style={{ listStyle: 'none', padding: 0, margin: '6px 0', display: 'grid', gap: 4 }}>
            {rules.seasons.map((s) => (
              <li key={s.id} style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                <strong style={{ minWidth: 110 }}>{s.name}</strong>
                <span style={{ minWidth: 170 }}>{mdText(s.fromMd)} – {mdText(s.toMd)}</span>
                <span>{formatShift({ start: s.shiftStart, end: s.shiftEnd, breakStart: s.breakStart, breakEnd: s.breakEnd })}</span>
                {s.everyBranch && <small className="section-hint">every branch</small>}
                {(!s.everyBranch || isSuper) && <>
                  <button type="button" className="filter-button icon-only" aria-label={`Change ${s.name}`} title="Change" disabled={busy} onClick={() => edit(s)}><Pencil size={13} /></button>
                  <button type="button" className="filter-button icon-only" aria-label={`Remove ${s.name}`} title="Remove" disabled={busy} onClick={() => remove(s)}><Trash2 size={13} /></button>
                </>}
              </li>
            ))}
            {!rules.seasons.length && <li className="section-hint">None yet: everyone works their own shift all year.</li>}
          </ul>
        </div>

        <div className="panel" style={{ padding: 12 }}>
          <strong>{f.id ? `Change ${f.name || 'season'}` : 'Add a season'}</strong>
          <div className="wl-form" style={{ marginTop: 8 }}>
            <label>Name<input value={f.name} maxLength={60} placeholder="e.g. Summer" onChange={set('name')} /></label>
            <MonthDay label="From" value={f.fromMd} onChange={(v) => setF({ ...f, fromMd: v })} />
            <MonthDay label="To" value={f.toMd} onChange={(v) => setF({ ...f, toMd: v })} />
            <label>Office opens<input type="time" value={f.shiftStart} onChange={set('shiftStart')} /></label>
            <label>Office closes<input type="time" value={f.shiftEnd} onChange={set('shiftEnd')} /></label>
            <label>Free time from<input type="time" value={f.breakStart} onChange={set('breakStart')} /><small className="reg-note">Optional (a gap in the day)</small></label>
            <label>Free time to<input type="time" value={f.breakEnd} onChange={set('breakEnd')} /></label>
            {isSuper && <label style={{ display: 'inline-flex', gap: 5, alignItems: 'center' }}><input type="checkbox" checked={f.everyBranch} onChange={(e) => setF({ ...f, everyBranch: e.target.checked })} />Every branch</label>}
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <button type="button" className="button primary" disabled={busy || !f.name.trim()} onClick={save}>{f.id ? 'Save season' : 'Add season'}</button>
            {f.id && <button type="button" className="filter-button" disabled={busy} onClick={() => setF(EMPTY)}>Cancel change</button>}
          </div>
        </div>

        {canUpdateStaff && emps.length > 0 && <div>
          <strong>Who follows season timings</strong>
          <p className="section-hint" style={{ margin: '2px 0 6px' }}>Untick anyone on their own hours (a part-timer, an evening trainer): they keep their own shift all year.</p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 4, maxHeight: 240, overflow: 'auto' }}>
            {emps.map((e) => (
              <label key={e.userId} style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                <input type="checkbox" checked={follow.has(e.userId)} onChange={(ev) => setFollow((s) => { const n = new Set(s); if (ev.target.checked) n.add(e.userId); else n.delete(e.userId); return n })} />
                <span>{e.name} <small className="section-hint">{formatShift({ start: e.shiftStart, end: e.shiftEnd, breakStart: e.breakStart, breakEnd: e.breakEnd })}</small></span>
              </label>
            ))}
          </div>
          <button type="button" className="filter-button" style={{ marginTop: 8 }} disabled={busy} onClick={saveFollow}>Save who follows</button>
        </div>}
        <Err msg={err} />{msg && <p className="text-green" style={{ fontSize: 12.5, margin: 0 }}>{msg}</p>}
      </div>
    </Modal>
  )
}

/** Set times for many old days: pick the employees and the days, then each day's shift time or the times typed in. */
export function BulkTimes({ employees, from, to, today, isSuper, onClose, onDone }: {
  employees: AttReport['employees']; from: string; to: string; today: string; isSuper: boolean; onClose: () => void; onDone: (m: string) => void
}) {
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [f, setF] = useState(from)
  const [t, setT] = useState(to)
  const [mode, setMode] = useState<'shift' | 'custom'>('shift')
  const [inT, setIn] = useState('')
  const [outT, setOut] = useState('')
  const [onlyEmpty, setOnlyEmpty] = useState(true)
  const [reason, setReason] = useState('')
  const [q, setQ] = useState('')
  const [err, setErr] = useState('')
  const [busy, start] = useTransition()
  const needReason = !isSuper
  const shown = employees.filter((e) => !q.trim() || `${e.name} ${e.empCode}`.toLowerCase().includes(q.trim().toLowerCase()))
  const all = shown.length > 0 && shown.every((e) => picked.has(e.userId))
  const save = () => start(async () => {
    setErr('')
    const res = await bulkSetTimesAction({ userIds: [...picked], from: f, to: t || f, mode, checkIn: mode === 'custom' ? inT || null : null, checkOut: mode === 'custom' ? outT || null : null, onlyEmpty, reason: reason.trim() || null })
    if (!res.ok) setErr(res.error)
    else onDone(`Times set on ${res.data!.changed} day${res.data!.changed === 1 ? '' : 's'}${res.data!.skipped ? ` (${res.data!.skipped} left alone: off days, leaves${onlyEmpty ? ' or already marked' : ''})` : ''}.`)
  })
  return (
    <Modal title="Set times for many days" onClose={onClose} wide>
      <p className="section-hint" style={{ marginTop: 0 }}>For days the card reader or tablet missed: set the times of old days at once. Weekly offs, holidays and full-day leaves are left alone. Each change is kept in the logs.</p>
      <div className="wl-form">
        <label>From<DateInput type="date" value={f} max={today} onChange={(e) => { setF(e.target.value); if (e.target.value > t) setT(e.target.value) }} /></label>
        <label>To<DateInput type="date" value={t} min={f} max={today} onChange={(e) => setT(e.target.value)} /></label>
        <label className="wide">Times
          <span style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
            <label style={{ display: 'inline-flex', gap: 5, alignItems: 'center' }}><input type="radio" checked={mode === 'shift'} onChange={() => setMode('shift')} />Each day’s shift time (season timings included)</label>
            <label style={{ display: 'inline-flex', gap: 5, alignItems: 'center' }}><input type="radio" checked={mode === 'custom'} onChange={() => setMode('custom')} />These times</label>
          </span>
        </label>
        {mode === 'custom' && <>
          <label>Check-in<input type="time" value={inT} onChange={(e) => setIn(e.target.value)} /><small className="reg-note">Blank keeps the day’s own</small></label>
          <label>Check-out<input type="time" value={outT} onChange={(e) => setOut(e.target.value)} /><small className="reg-note">Blank keeps the day’s own</small></label>
        </>}
        <label className="wide" style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={onlyEmpty} onChange={(e) => setOnlyEmpty(e.target.checked)} />Only days with no check-in (never overwrite times already recorded)</label>
        <label className="wide">Remark (why){needReason ? <span className="required-mark">*</span> : <small> (optional)</small>}<textarea rows={2} value={reason} maxLength={500} placeholder="e.g. Card reader was down from 3 to 5 December" onChange={(e) => setReason(e.target.value)} /></label>
      </div>
      <div style={{ marginTop: 10 }}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 6 }}>
          <strong>Employees ({picked.size} picked)</strong>
          <input value={q} placeholder="Search…" onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 200 }} />
          <label style={{ display: 'inline-flex', gap: 5, alignItems: 'center' }}><input type="checkbox" checked={all} onChange={(e) => setPicked((s) => { const n = new Set(s); shown.forEach((x) => (e.target.checked ? n.add(x.userId) : n.delete(x.userId))); return n })} />All shown</label>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 4, maxHeight: 220, overflow: 'auto' }}>
          {shown.map((e) => (
            <label key={e.userId} style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
              <input type="checkbox" checked={picked.has(e.userId)} onChange={(ev) => setPicked((s) => { const n = new Set(s); if (ev.target.checked) n.add(e.userId); else n.delete(e.userId); return n })} />
              <span>{e.name} <small className="section-hint">{e.empCode}</small></span>
            </label>
          ))}
        </div>
      </div>
      <Err msg={err} />
      <div className="modal-actions">
        <button type="button" className="filter-button" onClick={onClose}>Cancel</button>
        <button type="button" className="button primary" disabled={busy || !picked.size || !f || (mode === 'custom' && !inT && !outT) || (needReason && reason.trim().length < 3)} onClick={save}>{busy ? 'Saving…' : 'Set times'}</button>
      </div>
    </Modal>
  )
}
