// A student's daily class (start time + minutes) against a batch's hours. Pure, shared by the server and the pages.
// A student fits a batch when one lies inside the other: a 3-hour student (10–1) fits both a 10–12 and a 12–1 batch
// (and counts once in totals); a 1-hour student (10–11) fits a 10–12 batch. A class that only partly overlaps the
// batch (11–1 against 10–12) or not at all is a wrong match.

export const toMin = (t: string) => { const [h, m] = t.slice(0, 5).split(':').map(Number); return h * 60 + m }
export const fromMin = (n: number) => `${String(Math.floor(n / 60) % 24).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`
export const clock12 = (t: string) => { const n = toMin(t), h = Math.floor(n / 60) % 24, m = n % 60; return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}` }
/** "10:00 am – 1:00 pm" (or just the start when the length is unknown). */
export const classWindowText = (start: string, minutes?: number | null) => minutes ? `${clock12(start)} – ${clock12(fromMin(toMin(start) + minutes))}` : `from ${clock12(start)}`

export type TimeFit = { ok: boolean; overlap: number; reason: string | null }
/** Does a student's class (start, minutes) fit a batch (start, end)? Unknown times always fit. */
export function fitsBatch(student: { start: string | null; minutes: number | null }, batch: { start: string | null; end: string | null }): TimeFit {
  if (!student.start || !student.minutes || !batch.start || !batch.end) return { ok: true, overlap: 0, reason: null }
  const s1 = toMin(student.start), e1 = s1 + student.minutes, s2 = toMin(batch.start), e2 = toMin(batch.end)
  const overlap = Math.max(0, Math.min(e1, e2) - Math.max(s1, s2))
  const inside = (s2 >= s1 && e2 <= e1) || (s1 >= s2 && e1 <= e2)
  if (inside && overlap > 0) return { ok: true, overlap, reason: null }
  return { ok: false, overlap, reason: `Time does not match: the student’s class is ${classWindowText(student.start, student.minutes)}, the batch runs ${clock12(batch.start)} – ${clock12(batch.end)}` }
}
