// Drawing for the certificates, shared by the web page (SVG) and the PDF (pdf-lib drawSvgPath), so both look the same.
// All sizes are in millimetres on an A4 landscape sheet (297 x 210).

/** A guilloche rosette: many thin rotated ellipses around one centre, like the security pattern on a banknote. */
export function rosette(cx: number, cy: number, rx: number, ry: number, count: number): string[] {
  const paths: string[] = []
  for (let k = 0; k < count; k++) {
    const a = (Math.PI * k) / count
    const ca = Math.cos(a), sa = Math.sin(a)
    let d = ''
    for (let i = 0; i <= 72; i++) {
      const t = (2 * Math.PI * i) / 72
      const x = rx * Math.cos(t), y = ry * Math.sin(t)
      d += `${i ? 'L' : 'M'}${(cx + x * ca - y * sa).toFixed(2)},${(cy + x * sa + y * ca).toFixed(2)}`
    }
    paths.push(d + 'Z')
  }
  return paths
}

/** Small marks round a circle (the edge of the seal). */
export function ring(cx: number, cy: number, r: number, count: number, size: number): string {
  let d = ''
  for (let i = 0; i < count; i++) {
    const a = (2 * Math.PI * i) / count
    const x = cx + r * Math.cos(a), y = cy + r * Math.sin(a)
    d += `M${(x - size).toFixed(2)},${y.toFixed(2)}a${size},${size} 0 1,0 ${(2 * size).toFixed(2)},0a${size},${size} 0 1,0 ${(-2 * size).toFixed(2)},0`
  }
  return d
}

/** The words that run round the seal, one letter at a time (position and angle in degrees), for drawing without textPath. */
export function arcLetters(text: string, cx: number, cy: number, r: number, from: number, to: number): { ch: string; x: number; y: number; deg: number }[] {
  const chars = [...text]
  return chars.map((ch, i) => {
    const a = from + ((to - from) * (i + 0.5)) / chars.length // radians, 0 = right, clockwise in screen coordinates
    return { ch, x: cx + r * Math.cos(a), y: cy + r * Math.sin(a), deg: (a * 180) / Math.PI + 90 }
  })
}

export const SEAL_TOP = 'techcadd · YOUR SKILL & TECHNOLOGY PARTNER ·'
export const fmtCertDate = (iso: string | null) => (iso ? new Date(iso.length > 10 ? iso : `${iso}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : '')
export const durationText = (weeks: number | null, hours: number | null) => {
  const w = weeks ? (weeks % 4 === 0 && weeks >= 8 ? `${weeks / 4} months` : `${weeks} weeks`) : null
  return [w, hours ? `${hours} hours` : null].filter(Boolean).join(' · ')
}

/** Hours of class per class day (Monday to Saturday). */
export const CLASS_HOURS_PER_DAY = 2
/**
 * How long the student studied, from the joining date to the day the certificate was issued (India time): the days,
 * the months they come to (rounded), and the hours at two a class day (Sundays off). Null when the dates are missing
 * or out of order.
 */
export function studySpan(joined: string | null, issuedAt: string | null): { days: number; months: number; hours: number } | null {
  if (!joined || !issuedAt) return null
  const day = (s: string) => Date.parse(`${s.slice(0, 10)}T00:00:00Z`)
  const issued = new Date(issuedAt).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) // YYYY-MM-DD
  const from = day(joined), to = day(issued)
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) return null
  const days = Math.round((to - from) / 86400000)
  let classDays = 0
  for (let t = from; t < to; t += 86400000) if (new Date(t).getUTCDay() !== 0) classDays++
  return { days, months: Math.max(1, Math.round(days / 30.44)), hours: classDays * CLASS_HOURS_PER_DAY }
}
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`
/** The certificate's short length: whole months from two months up ("3 months"), days below that ("45 days"). */
export const spanLength = (s: { days: number; months: number }) => (s.days >= 60 ? plural(s.months, 'month') : plural(s.days, 'day'))
/** The verify page's line: "≈ 3 months · 100 days · 172 hours". */
export const spanText = (s: { days: number; months: number; hours: number }) =>
  [s.days >= 60 ? `≈ ${plural(s.months, 'month')}` : null, plural(s.days, 'day'), plural(s.hours, 'hour')].filter(Boolean).join(' · ')
