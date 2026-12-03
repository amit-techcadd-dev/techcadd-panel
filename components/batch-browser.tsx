'use client'
// The batches as a grid of cards or a list, with filters: search, trainer, time of day, online / offline and today's
// attendance (marked, not marked, no class today). Used by Batches and Class Management; clicking a batch picks it
// (the page shows its details under the list). The view (grid / list) is remembered on this device.
import { useEffect, useMemo, useState } from 'react'
import { LayoutGrid, List, Search, Wifi } from 'lucide-react'
import { WEEKDAYS } from '@/components/timetable'
import { classWindowText } from '@/lib/class-time'
import type { RosterRow } from '@/modules/academics/service'

export type BrowsableBatch = {
  id: string; name: string; course: string | null; department: string; trainer?: string | null; trainerId?: string | null
  members: number; capacity?: number | null; timing: string | null; isOnline?: boolean; otherBranch?: string | null
  startTime?: string | null; endTime?: string | null; days?: number[] | null; room?: string | null
  classToday?: boolean; markedToday?: boolean; lastClass?: string | null
}

const fmt = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
const t12 = (t: string) => { const [h, m] = t.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}` }
export const daysText = (d?: number[] | null) => (d?.length ? (d.length === 7 ? 'Every day' : d.length === 6 && !d.includes(7) ? 'Mon – Sat' : d.map((x) => WEEKDAYS[x - 1]).join(', ')) : null)
export const timeText = (b: Pick<BrowsableBatch, 'startTime' | 'endTime' | 'timing'>) => (b.startTime ? `${t12(b.startTime)}${b.endTime ? ` – ${t12(b.endTime)}` : ''}` : b.timing)
const slotOf = (b: BrowsableBatch) => { if (!b.startTime) return 'none'; const h = Number(b.startTime.slice(0, 2)); return h < 12 ? 'morning' : h < 16 ? 'afternoon' : 'evening' }
const todayOf = (b: BrowsableBatch) => (!b.classToday ? 'none' : b.markedToday ? 'marked' : 'unmarked')

/** Today's attendance of the batch: marked, not marked yet, or no class today. */
export function TodayBadge({ b }: { b: BrowsableBatch }) {
  if (b.classToday === undefined) return null
  const s = todayOf(b)
  return <span className={`status-badge status-${s === 'marked' ? 'green' : s === 'unmarked' ? 'amber' : 'slate'}`} title={b.lastClass ? `Last class marked: ${fmt(b.lastClass)}` : 'No class marked yet'}>
    <span className="status-dot" />{s === 'marked' ? 'Today: attendance marked' : s === 'unmarked' ? 'Today: not marked yet' : 'No class today'}</span>
}

export function BatchBrowser<T extends BrowsableBatch>({ batches, picked, onPick, showTrainer = true, storageKey = 'batch-view' }: {
  batches: T[]; picked: string | null; onPick: (id: string) => void; showTrainer?: boolean; storageKey?: string
}) {
  const [view, setView] = useState<'grid' | 'list'>('grid')
  useEffect(() => { try { const v = localStorage.getItem(storageKey); if (v === 'grid' || v === 'list') setView(v) } catch { /* ignore */ } }, [storageKey])
  const pickView = (v: 'grid' | 'list') => { setView(v); try { localStorage.setItem(storageKey, v) } catch { /* ignore */ } }
  const [q, setQ] = useState('')
  const [trainer, setTrainer] = useState('')
  const [slot, setSlot] = useState('')
  const [mode, setMode] = useState('')
  const [today, setToday] = useState('')
  const trainers = useMemo(() => [...new Map(batches.filter((b) => b.trainerId && b.trainer).map((b) => [b.trainerId!, b.trainer!])).entries()].sort((a, b) => a[1].localeCompare(b[1])), [batches])
  const hasOnline = batches.some((b) => b.isOnline), hasOffline = batches.some((b) => !b.isOnline)
  const hasToday = batches.some((b) => b.classToday !== undefined)
  const shown = batches.filter((b) => {
    const text = `${b.name} ${b.course ?? ''} ${b.department} ${b.trainer ?? ''} ${b.room ?? ''}`.toLowerCase()
    if (q.trim() && !text.includes(q.trim().toLowerCase())) return false
    if (trainer && (trainer === 'none' ? !!b.trainerId : b.trainerId !== trainer)) return false
    if (slot && slotOf(b) !== slot) return false
    if (mode && (mode === 'online') !== !!b.isOnline) return false
    if (today && todayOf(b) !== today) return false
    return true
  })
  const any = q || trainer || slot || mode || today
  return (
    <div className="bb">
      <div className="bb-bar">
        <label className="bb-search"><Search size={15} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search batch, course, trainer or room…" aria-label="Search batches" /></label>
        {showTrainer && <select className={`toolbar-select${trainer ? ' is-set' : ''}`} value={trainer} onChange={(e) => setTrainer(e.target.value)} aria-label="Trainer">
          <option value="">Trainer: all</option><option value="none">No trainer yet</option>{trainers.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
        </select>}
        <select className={`toolbar-select${slot ? ' is-set' : ''}`} value={slot} onChange={(e) => setSlot(e.target.value)} aria-label="Time">
          <option value="">Time: all</option><option value="morning">Morning (before 12)</option><option value="afternoon">Afternoon (12 – 4)</option><option value="evening">Evening (after 4)</option><option value="none">Time not set</option>
        </select>
        {hasOnline && hasOffline && <select className={`toolbar-select${mode ? ' is-set' : ''}`} value={mode} onChange={(e) => setMode(e.target.value)} aria-label="Mode">
          <option value="">Online &amp; offline</option><option value="offline">Offline (classroom)</option><option value="online">Online</option>
        </select>}
        {hasToday && <select className={`toolbar-select${today ? ' is-set' : ''}`} value={today} onChange={(e) => setToday(e.target.value)} aria-label="Today's attendance">
          <option value="">Today: all</option><option value="unmarked">Today: not marked yet</option><option value="marked">Today: marked</option><option value="none">No class today</option>
        </select>}
        {any && <button type="button" className="link-button" onClick={() => { setQ(''); setTrainer(''); setSlot(''); setMode(''); setToday('') }}>Clear</button>}
        <span className="bb-count">{shown.length} of {batches.length}</span>
        <div className="seg bb-view" role="radiogroup" aria-label="View">
          <button type="button" role="radio" aria-checked={view === 'grid'} className={view === 'grid' ? 'on' : ''} onClick={() => pickView('grid')} title="Grid"><LayoutGrid size={15} /></button>
          <button type="button" role="radio" aria-checked={view === 'list'} className={view === 'list' ? 'on' : ''} onClick={() => pickView('list')} title="List"><List size={15} /></button>
        </div>
      </div>
      {!shown.length ? <p className="section-hint" style={{ padding: 16 }}>No batch matches these filters.</p> : view === 'grid' ? (
        <div className="bb-grid">
          {shown.map((b) => {
            const full = !!b.capacity && b.members >= b.capacity
            return (
              <button key={b.id} type="button" className={`bb-card${b.id === picked ? ' on' : ''}`} onClick={() => onPick(b.id)}>
                <div className="bb-card-top"><strong>{b.name}</strong>{b.isOnline && <span className="bb-tag"><Wifi size={11} /> Online</span>}</div>
                <small>{b.course ?? b.department}{b.otherBranch ? ` · ${b.otherBranch}` : ''}</small>
                {showTrainer && <span className={b.trainer ? 'bb-line' : 'bb-line text-amber'}>{b.trainer ? `Trainer: ${b.trainer}` : 'No trainer yet'}</span>}
                <span className="bb-line">{[daysText(b.days), timeText(b), b.room].filter(Boolean).join(' · ') || 'Days and time not set'}</span>
                <div className="bb-seats"><i style={{ width: `${b.capacity ? Math.min(100, Math.round((100 * b.members) / b.capacity)) : b.members ? 100 : 0}%` }} className={full ? 'full' : undefined} /></div>
                <span className="bb-line">{b.members}{b.capacity ? ` / ${b.capacity}` : ''} student{b.members === 1 ? '' : 's'}{full ? ' · Full' : ''}</span>
                <TodayBadge b={b} />
              </button>
            )
          })}
        </div>
      ) : (
        <div className="table-scroll">
          <table>
            <thead><tr><th>Batch</th><th>Course</th>{showTrainer && <th>Trainer</th>}<th>Days &amp; time</th><th>Students</th>{hasToday && <th>Today</th>}</tr></thead>
            <tbody>
              {shown.map((b) => (
                <tr key={b.id} className={b.id === picked ? 'row-picked' : undefined} style={{ cursor: 'pointer' }} onClick={() => onPick(b.id)}>
                  <td><strong>{b.name}</strong>{b.isOnline && <span className="bb-tag" style={{ marginLeft: 6 }}><Wifi size={11} /> Online</span>}{b.otherBranch && <small style={{ display: 'block' }}>{b.otherBranch}</small>}</td>
                  <td>{b.course ?? b.department}</td>
                  {showTrainer && <td className={b.trainer ? undefined : 'text-amber'}>{b.trainer ?? 'No trainer yet'}</td>}
                  <td>{daysText(b.days) ?? '—'}<small style={{ display: 'block' }}>{[timeText(b), b.room].filter(Boolean).join(' · ')}</small></td>
                  <td>{b.members}{b.capacity ? ` / ${b.capacity}` : ''}</td>
                  {hasToday && <td><TodayBadge b={b} />{b.lastClass && <small style={{ display: 'block' }}>Last: {fmt(b.lastClass)}</small>}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

/** A student's daily class against this batch: the time, the hours held here, their other batches and any mismatch. */
export function ClassTimeCell({ r }: { r: RosterRow }) {
  if (!r.classStart) return <small className="text-amber" title="Set it in Registration → Edit">Class time not set</small>
  const h = (m: number) => `${m % 60 ? (m / 60).toFixed(1) : m / 60}h`
  return (
    <div>
      <strong>{classWindowText(r.classStart, r.classMinutes)}</strong>
      {r.classMinutes && r.minutesHere > 0 && r.minutesHere < r.classMinutes && <small style={{ display: 'block' }}>{h(r.minutesHere)} of {h(r.classMinutes)} in this batch</small>}
      {r.otherBatches.length > 0 && <small style={{ display: 'block' }}>Also in: {r.otherBatches.map((o) => o.name).join(', ')}</small>}
      {r.timeProblem && <span className="status-badge status-red" title={r.timeProblem}><span className="status-dot" />Time does not match</span>}
      {!r.timeProblem && r.uncovered > 0 && <span className="status-badge status-amber" title="Put the student in another batch for the rest of their class"><span className="status-dot" />{h(r.uncovered)} without a batch</span>}
    </div>
  )
}

