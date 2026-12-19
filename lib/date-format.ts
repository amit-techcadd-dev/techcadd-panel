/**
 * A date formatter made once and reused: `const dmy = dateFormat({ day: 'numeric', month: 'short' })`, then `dmy(date)`.
 * The same text as date.toLocaleDateString('en-IN', options) (or toLocaleString, with hours), which builds a new
 * formatter on every call: on a list of 25-300 rows that was a tenth of all the server's work. Make it at the top of the
 * file, never inside a component or a loop. Options must name the parts to show.
 * Always Indian time unless the options say otherwise: the server runs in UTC, so without it a page first showed times
 * 5 h 30 min early, until the browser drew them again.
 */
export function dateFormat(options: Intl.DateTimeFormatOptions): (d: Date) => string {
  const f = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', ...options })
  return (d) => (Number.isNaN(d.getTime()) ? 'Invalid Date' : f.format(d))
}
