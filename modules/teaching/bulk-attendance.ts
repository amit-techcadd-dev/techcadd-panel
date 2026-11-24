// Bulk attendance (Class Management / My Classes → Today → Many days): one batch over several days at once - a grid of
// students × days, filled with what is already marked. Saving makes each day's class when there is none (its topics
// are left as they are) and marks the attendance of every day given, with the same rules as one day: only members of
// the batch, nothing before a student's joining date, no day ahead, and an earlier day's mark changes only with
// "Change attendance". A holiday is shown with its remark and takes no marks; a student on leave is L.
import { batchRoster, markAttendance, type AttendanceMark } from '@/modules/academics/service'
import type { Actor, Tx } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'
import { ensureSession } from './service'

/** At most this many days in one grid. */
export const MAX_GRID_DAYS = 31
const ISO = /^\d{4}-\d{2}-\d{2}$/
const WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export type GridDay = { date: string; weekday: string; held: boolean; holiday: string | null; standIn: string | null }
export type GridStudent = { registrationId: string; name: string; regNo: string; joinedOn: string }
export type GridMark = 'P' | 'A' | 'L'
/** marks[date][registrationId]: P present, A absent, L on leave, null not marked yet; missing = not joined yet that day */
export type AttendanceGrid = { from: string; to: string; days: GridDay[]; students: GridStudent[]; marks: Record<string, Record<string, GridMark | null>> }

function dates(from: string, to: string) {
  if (!ISO.test(from) || !ISO.test(to)) throw new Error('Pick the first and last day')
  if (from > to) throw new Error('The first day is after the last day')
  if (to > todayIST()) throw new Error('Attendance can be marked only for today or an earlier day')
  const out: string[] = []
  const d = new Date(`${from}T00:00:00Z`)
  while (d.toISOString().slice(0, 10) <= to) {
    out.push(d.toISOString().slice(0, 10))
    if (out.length > MAX_GRID_DAYS) throw new Error(`At most ${MAX_GRID_DAYS} days at once`)
    d.setUTCDate(d.getUTCDate() + 1)
  }
  return out
}

export async function attendanceGrid(tx: Tx, actor: Actor, batchId: string, from: string, to: string): Promise<AttendanceGrid> {
  const list = dates(from, to)
  const days: GridDay[] = []
  const marks: AttendanceGrid['marks'] = {}
  const students = new Map<string, GridStudent>()
  for (const date of list) {
    const r = await batchRoster(tx, actor, batchId, date)
    days.push({ date, weekday: WEEK[new Date(`${date}T00:00:00Z`).getUTCDay()], held: !!r.sessionId, holiday: r.day?.holiday?.remark ?? null, standIn: r.day?.standIn?.name ?? null })
    marks[date] = {}
    for (const s of r.rows) {
      students.set(s.registrationId, { registrationId: s.registrationId, name: s.name, regNo: s.regNo, joinedOn: s.joinedOn })
      if (!s.notJoined) marks[date][s.registrationId] = s.present == null ? null : s.leave ? 'L' : s.present ? 'P' : 'A'
    }
  }
  return { from, to, days, students: [...students.values()].sort((a, b) => a.name.localeCompare(b.name)), marks }
}

export async function saveAttendanceGrid(tx: Tx, actor: Actor, batchId: string, days: { date: string; marks: AttendanceMark[] }[]) {
  if (!days.length) throw new Error('Tick at least one day')
  if (days.length > MAX_GRID_DAYS) throw new Error(`At most ${MAX_GRID_DAYS} days at once`)
  const today = todayIST()
  let n = 0, saved = 0
  for (const d of [...days].sort((a, b) => a.date.localeCompare(b.date))) {
    if (!ISO.test(d.date) || d.date > today) throw new Error('Attendance can be marked only for today or an earlier day')
    if (!d.marks.length) continue
    const sessionId = await ensureSession(tx, actor, batchId, d.date)
    await markAttendance(tx, actor, sessionId, d.marks)
    n++; saved += d.marks.length
  }
  return { days: n, marks: saved }
}
