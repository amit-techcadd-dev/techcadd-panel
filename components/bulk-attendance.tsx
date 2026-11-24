'use client'
// Bulk attendance (Today → Many days): the batch's students × several days in one grid. Already-marked days come filled
// in; an unmarked day starts as everyone present. Tick the days to save (Sundays and days with no class start
// unticked), tap a cell for P / A, or a whole day / a whole student at once, then save every ticked day together.
import { useEffect, useMemo, useState, useTransition } from 'react'
import { Check, UserCheck, UserX } from 'lucide-react'
import { attendanceGridAction, saveAttendanceGridAction } from '@/app/actions'
import { Err } from '@/components/modal'
import type { AttendanceGrid } from '@/modules/teaching/bulk-attendance'

const iso = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
const todayIso = () => iso(new Date())
const addDays = (day: string, n: number) => { const d = new Date(`${day}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const mondayOf = (day: string) => addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7))
const RANGES: [string, () => [string, string]][] = [
  ['This week', () => [mondayOf(todayIso()), todayIso()]],
  ['Last week', () => [addDays(mondayOf(todayIso()), -7), addDays(mondayOf(todayIso()), -1)]],
  ['Last 7 days', () => [addDays(todayIso(), -6), todayIso()]],
  ['This month', () => [`${todayIso().slice(0, 8)}01`, todayIso()]],
]

export function BulkAttendance({ batchId, onSaved }: { batchId: string; onSaved: (m: string) => void }) {
  const [[from, to], setRange] = useState<[string, string]>(RANGES[0][1]())
  const [grid, setGrid] = useState<AttendanceGrid | null>(null)
  const [cells, setCells] = useState<Record<string, Record<string, boolean>>>({})
  const [on, setOn] = useState<Record<string, boolean>>({})
  const [q, setQ] = useState('')
  const [error, setError] = useState('')
  const [pending, start] = useTransition()

  const load = () => {
    setGrid(null); setError('')
    attendanceGridAction(batchId, from, to).then((r) => {
      if (!r.ok) return setError(r.error)
      const g = r.data!
      setGrid(g)
      setCells(Object.fromEntries(g.days.map((d) => [d.date, Object.fromEntries(Object.entries(g.marks[d.date]).map(([id, v]) => [id, v ?? true]))])))
      // a day with a class, or any day but Sunday, starts ticked
      setOn(Object.fromEntries(g.days.map((d) => [d.date, d.held || d.weekday !== 'Sun'])))
    })
  }
  useEffect(load, [batchId, from, to]) // eslint-disable-line react-hooks/exhaustive-deps

  const students = useMemo(() => (grid?.students ?? []).filter((s) => !q.trim() || `${s.name} ${s.regNo}`.toLowerCase().includes(q.trim().toLowerCase())), [grid, q])
  const days = grid?.days ?? []
  const picked = days.filter((d) => on[d.date])
  const has = (date: string, id: string) => grid ? id in grid.marks[date] : false
  const setCell = (date: string, id: string, v: boolean) => setCells((c) => ({ ...c, [date]: { ...c[date], [id]: v } }))
  const setDay = (date: string, v: boolean) => setCells((c) => ({ ...c, [date]: Object.fromEntries(Object.keys(c[date] ?? {}).map((id) => [id, v])) }))
  const setStudent = (id: string, v: boolean) => setCells((c) => Object.fromEntries(Object.entries(c).map(([date, row]) => [date, id in row && on[date] ? { ...row, [id]: v } : row])))
  const tally = picked.reduce((t, d) => { for (const v of Object.values(cells[d.date] ?? {})) { if (v) t.p++; else t.a++ } return t }, { p: 0, a: 0 })
  const changedFromSaved = (date: string) => grid ? Object.entries(cells[date] ?? {}).some(([id, v]) => grid.marks[date][id] !== null && grid.marks[date][id] !== v) : false

  const save = () => start(async () => {
    setError('')
    const payload = picked.map((d) => ({ date: d.date, marks: Object.entries(cells[d.date] ?? {}).map(([registrationId, present]) => ({ registrationId, present })) }))
    const r = await saveAttendanceGridAction(batchId, payload)
    if (!r.ok) return setError(r.error ?? 'Could not save')
    const res = r.data as { days: number; marks: number } | undefined
    onSaved(`Attendance saved for ${res?.days ?? picked.length} day${(res?.days ?? picked.length) === 1 ? '' : 's'}: ${tally.p} present, ${tally.a} absent`)
    load()
  })

  const fmt = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })
  return (
    <div className="tp-today">
      <div className="tp-today-top" style={{ flexWrap: 'wrap', gap: 8 }}>
        <div className="row-actions" style={{ flexWrap: 'wrap' }}>
          {RANGES.map(([label, r]) => { const [f, t] = r(); return <button key={label} type="button" className={f === from && t === to ? 'button primary' : 'filter-button'} style={{ padding: '4px 10px' }} onClick={() => setRange([f, t])}>{label}</button> })}
          <label className="filter-button" style={{ gap: 4 }}>From<input type="date" value={from} max={to} onChange={(e) => e.target.value && setRange([e.target.value, to])} style={{ border: 0, background: 'transparent' }} /></label>
          <label className="filter-button" style={{ gap: 4 }}>To<input type="date" value={to} min={from} max={todayIso()} onChange={(e) => e.target.value && setRange([from, e.target.value])} style={{ border: 0, background: 'transparent' }} /></label>
        </div>
        <div className="tp-tally"><span className="p"><strong>{tally.p}</strong> present</span><span className="a"><strong>{tally.a}</strong> absent</span><span><strong>{picked.length}</strong> day{picked.length === 1 ? '' : 's'}</span></div>
      </div>
      <p className="section-hint tp-hint">Every student starts present on a day not marked yet: tap a cell to switch P / A, or use a day’s or a student’s buttons. Untick a day with no class (Sundays start unticked). A dash means the student had not joined yet. Saving does not change the topics of those days.</p>
      {(grid?.students.length ?? 0) > 8 && <input className="tp-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a student…" aria-label="Find a student" />}
      {!grid ? (error ? null : <p className="section-hint">Loading…</p>) : !grid.students.length ? <p className="section-hint">No students in this batch yet.</p> : (
        <div style={{ overflow: 'auto', maxHeight: '62vh', border: '1px solid rgba(148,163,184,0.35)', borderRadius: 10 }}>
          <table style={{ borderCollapse: 'separate', borderSpacing: 0, fontSize: 13, minWidth: '100%' }}>
            <thead>
              <tr>
                <th style={{ position: 'sticky', left: 0, top: 0, zIndex: 3, background: 'var(--panel-bg, #fff)', textAlign: 'left', padding: 8, minWidth: 190 }}>Student</th>
                {days.map((d) => (
                  <th key={d.date} style={{ position: 'sticky', top: 0, zIndex: 2, background: on[d.date] ? 'var(--panel-bg, #fff)' : '#f1f5f9', padding: '6px 4px', minWidth: 74, textAlign: 'center', opacity: on[d.date] ? 1 : 0.6 }}>
                    <label style={{ display: 'grid', justifyItems: 'center', gap: 2, cursor: 'pointer' }} title={on[d.date] ? 'Saved with the others: untick if there was no class' : 'Not saved: tick to mark this day'}>
                      <input type="checkbox" checked={!!on[d.date]} onChange={(e) => setOn({ ...on, [d.date]: e.target.checked })} />
                      <span>{d.weekday} {fmt(d.date)}</span>
                      <small style={{ fontWeight: 400, color: d.held ? '#16a34a' : '#94a3b8' }}>{d.held ? 'class held' : 'no class yet'}{changedFromSaved(d.date) ? ' · changed' : ''}</small>
                    </label>
                    {on[d.date] && <span style={{ display: 'flex', gap: 2, justifyContent: 'center', marginTop: 3 }}>
                      <button type="button" className="filter-button" style={{ padding: '1px 6px', fontSize: 11 }} onClick={() => setDay(d.date, true)} title="Everyone present this day">P</button>
                      <button type="button" className="filter-button" style={{ padding: '1px 6px', fontSize: 11 }} onClick={() => setDay(d.date, false)} title="Everyone absent this day">A</button>
                    </span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {students.map((s) => (
                <tr key={s.registrationId}>
                  <td style={{ position: 'sticky', left: 0, zIndex: 1, background: 'var(--panel-bg, #fff)', padding: '6px 8px', borderTop: '1px solid rgba(148,163,184,0.25)' }}>
                    <strong style={{ display: 'block' }}>{s.name}</strong>
                    <small style={{ color: '#64748b' }}>{s.regNo}</small>
                    <span style={{ display: 'inline-flex', gap: 4, marginLeft: 6 }}>
                      <button type="button" className="link-button" style={{ fontSize: 11 }} onClick={() => setStudent(s.registrationId, true)} title="Present on every ticked day"><UserCheck size={11} /> all P</button>
                      <button type="button" className="link-button" style={{ fontSize: 11 }} onClick={() => setStudent(s.registrationId, false)} title="Absent on every ticked day"><UserX size={11} /> all A</button>
                    </span>
                  </td>
                  {days.map((d) => {
                    const joined = has(d.date, s.registrationId)
                    const v = cells[d.date]?.[s.registrationId]
                    return (
                      <td key={d.date} style={{ textAlign: 'center', padding: 3, borderTop: '1px solid rgba(148,163,184,0.25)', opacity: on[d.date] ? 1 : 0.35 }}>
                        {!joined ? <span style={{ color: '#94a3b8' }} title={`Joins ${s.joinedOn}`}>—</span> : (
                          <button type="button" disabled={!on[d.date]} onClick={() => setCell(d.date, s.registrationId, !v)} aria-label={`${s.name} on ${d.date}: ${v ? 'present' : 'absent'}`}
                            style={{ width: 34, height: 30, borderRadius: 8, border: 0, fontWeight: 700, cursor: on[d.date] ? 'pointer' : 'default', background: v ? '#dcfce7' : '#fee2e2', color: v ? '#166534' : '#991b1b',
                              outline: grid.marks[d.date][s.registrationId] === null ? '1px dashed #94a3b8' : 'none' }}>{v ? 'P' : 'A'}</button>
                        )}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Err msg={error} />
      <div className="tp-savebar">
        <span><strong>{picked.length}</strong> day{picked.length === 1 ? '' : 's'} to save · dashed = not marked before</span>
        <button type="button" className="button primary" disabled={pending || !grid || !picked.length} onClick={save}><Check size={15} /> {pending ? 'Saving…' : `Save ${picked.length} day${picked.length === 1 ? '' : 's'}`}</button>
      </div>
    </div>
  )
}
