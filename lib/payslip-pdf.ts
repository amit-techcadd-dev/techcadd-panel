import 'server-only'
// A salary slip as an A4 PDF, laid out as head office's own slip: on the company letterhead (Payroll → Payslip design),
// "Salary Slip" and the month, the employee's name, location, total days, joining date, days present (paid) and how
// the salary is paid, then Earnings | Rs. | Deduction | Rs. with their totals, the net pay in figures and words, and
// the stamp at the foot. pdf-lib, with the Unicode fonts of lib/pdf-fonts.ts.
import { PDFDocument, rgb, type PDFImage, type PDFPage, type RGB } from 'pdf-lib'
import { embedFaces, type Face } from '@/lib/pdf-fonts'
import { rupeesInWords } from '@/lib/money'
import { PAY_MODES, type PayMode, type PayslipView } from '@/modules/hr/payroll'

const MM = 72 / 25.4
const ink = rgb(0.07, 0.09, 0.15), grey = rgb(0.4, 0.43, 0.48), rule = rgb(0.2, 0.22, 0.26), band = rgb(0.78, 0.78, 0.78)

function text(page: PDFPage, s: string, x: number, y: number, font: Face, size: number, opts: { color?: RGB; align?: 'left' | 'right' | 'center'; maxWidth?: number } = {}) {
  let str = s
  if (opts.maxWidth && font.widthOfTextAtSize(str, size) > opts.maxWidth) {
    while (str.length > 1 && font.widthOfTextAtSize(str + '...', size) > opts.maxWidth) str = [...str].slice(0, -1).join('')
    str += '...'
  }
  const w = font.widthOfTextAtSize(str, size)
  font.draw(page, str, { x: x - (opts.align === 'right' ? w : opts.align === 'center' ? w / 2 : 0), y, size, color: opts.color ?? ink })
}

/** A picture given as a data: URL or a file under public/ (PNG or JPG). */
async function image(doc: PDFDocument, src: string | null): Promise<PDFImage | null> {
  if (!src) return null
  let bytes: Uint8Array | null = null, png = false
  const m = /^data:image\/(png|jpe?g);base64,(.+)$/i.exec(src)
  if (m) { bytes = new Uint8Array(Buffer.from(m[2], 'base64')); png = m[1].toLowerCase() === 'png' }
  else if (src.startsWith('/') && /\.(png|jpe?g)$/i.test(src) && !src.includes('..')) {
    const { readFile } = await import('fs/promises')
    const { join } = await import('path')
    const b = await readFile(join(process.cwd(), 'public', src.slice(1))).catch(() => null)
    if (b) { bytes = new Uint8Array(b); png = /\.png$/i.test(src) }
  }
  if (!bytes) return null
  return (png ? doc.embedPng(bytes) : doc.embedJpg(bytes)).catch(() => null)
}

export const monthLabel = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const days = (n: number) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100)) // a late cut of minutes leaves two decimals (0145)
/** "10,000/-", "10,000.50/-"; nothing: "-" (as on head office's slip). */
const rs = (paise: number) => {
  if (!paise) return '-'
  const r = paise / 100
  return `${r.toLocaleString('en-IN', { minimumFractionDigits: Number.isInteger(r) ? 0 : 2, maximumFractionDigits: 2 })}/-`
}
const dmy = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '-')

export type PayslipArt = { letterhead: string | null; stamp: string | null; company: string; contact: string }

export async function payslipPdf(s: PayslipView, art: PayslipArt): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.setTitle(`Salary Slip ${s.empCode} ${s.month}`); doc.setAuthor(art.company); doc.setCreator('techcadd ERP')
  const page = doc.addPage([210 * MM, 297 * MM])
  const { width: W, height: H } = page.getSize()
  const { sans: reg, sansBold: bold } = await embedFaces(doc, ['sans', 'sansBold'])
  const [head, stamp] = [await image(doc, art.letterhead), await image(doc, art.stamp)]

  // the letterhead behind the page; without one, the company's name across the top
  if (head) page.drawImage(head, { x: 0, y: 0, width: W, height: H })
  else {
    text(page, art.company, 22 * MM, H - 20 * MM, bold, 16, { color: rgb(0.04, 0.11, 0.42) })
    page.drawRectangle({ x: 22 * MM, y: H - 25 * MM, width: W - 44 * MM, height: 0.5 * MM, color: rgb(0.04, 0.11, 0.42) })
    if (art.contact) text(page, art.contact, 22 * MM, 18 * MM, reg, 8.5, { color: grey })
  }
  if (!s.released) bold.draw(page, 'DRAFT', { x: W / 2 - 110, y: H / 2 - 40, size: 90, color: rgb(0.86, 0.15, 0.15), opacity: 0.12, rotate: 30 })

  // the letterhead's writing room: 40 mm from the top to 263 mm, 18 mm from the sides
  const L = 18 * MM, R = W - 18 * MM
  let y = H - 44 * MM

  text(page, 'Salary Slip', W / 2, y, bold, 15, { align: 'center' })
  y -= 18
  text(page, monthLabel(s.month), W / 2, y, bold, 13, { align: 'center' })
  y -= 30

  // Emp Name : …   DOJ : …   (two columns, the labels lined up)
  const rowsL: [string, string][] = [['Emp Name', s.name], ['Location', s.location ?? s.branchName], ['Total Days', days(s.monthDays)]]
  const rowsR: [string, string][] = [['DOJ', dmy(s.joiningDate ? String(s.joiningDate) : null)], ['Present', days(Number(s.paidDays))], ['Mode', PAY_MODES[s.payMode as PayMode] ?? s.payMode]]
  if (s.empCode || s.designation) { rowsL.push(['Emp Code', s.empCode]); rowsR.push(['Designation', s.designation ?? '-']) }
  const xl = L + 14 * MM, xr = L + 100 * MM, lw = 26 * MM, rw = 27 * MM
  rowsL.forEach(([k, v], i) => {
    const yy = y - i * 15
    text(page, k, xl, yy, bold, 10); text(page, ':', xl + lw, yy, bold, 10); text(page, v, xl + lw + 8, yy, bold, 10, { maxWidth: xr - xl - lw - 16 })
    const [k2, v2] = rowsR[i]
    text(page, k2, xr, yy, bold, 10); text(page, ':', xr + rw, yy, bold, 10); text(page, v2, xr + rw + 8, yy, bold, 10, { maxWidth: R - xr - rw - 8 })
  })
  y -= rowsL.length * 15 + 16

  // Earnings | Rs. | Deduction | Rs.
  const tw = R - L
  const cols = [0, 0.31, 0.46, 0.85, 1].map((f) => L + f * tw)
  const earn: [string, number][] = [['Basic', s.earnedBasic], ['Conveyance', s.earnedConveyance], ['House rent Allowance', s.earnedHra], ['Fuel Allowance', s.earnedFuel]]
  if (s.earnedAllowances || s.allowances) earn.push(['Other Allowances', s.earnedAllowances])
  if (s.bonus) earn.push(['Bonus', s.bonus])
  const ded: [string, number][] = [['Professional Tax', s.profTax], ['Employee PF', s.pf], ['Income Tax', s.tds]]
  if (s.esi) ded.push(['ESI', s.esi])
  if (s.otherDeduction) ded.push(['Other Deduction', s.otherDeduction])
  const n = Math.max(earn.length, ded.length)
  const rowH = 21
  const top = y
  const rowsTotal = n + 2 // header + rows + total
  const bottom = top - rowsTotal * rowH
  page.drawRectangle({ x: L, y: top - rowH, width: tw, height: rowH, color: band })
  page.drawRectangle({ x: L, y: bottom, width: tw, height: rowH, color: band })
  for (let i = 0; i <= rowsTotal; i++) page.drawLine({ start: { x: L, y: top - i * rowH }, end: { x: R, y: top - i * rowH }, thickness: 0.7, color: rule })
  for (const x of cols) page.drawLine({ start: { x, y: top }, end: { x, y: bottom }, thickness: 0.7, color: rule })
  const cell = (row: number, col: number, v: string, font: Face) => text(page, v, cols[col] + 6, top - row * rowH - rowH + 6.5, font, 10.5, { maxWidth: cols[col + 1] - cols[col] - 10 })
  cell(0, 0, 'Earnings', bold); cell(0, 1, 'Rs.', bold); cell(0, 2, 'Deduction', bold); cell(0, 3, 'Rs.', bold)
  for (let i = 0; i < n; i++) {
    const e = earn[i], d = ded[i]
    if (e) { cell(i + 1, 0, e[0], reg); cell(i + 1, 1, rs(e[1]), e[0] === 'Basic' && e[1] ? bold : reg) }
    if (d) { cell(i + 1, 2, d[0], reg); cell(i + 1, 3, rs(d[1]), reg) }
  }
  const totalEarn = s.earned + s.bonus
  const totalDed = s.pf + s.esi + s.profTax + s.tds + s.otherDeduction
  cell(n + 1, 0, 'Total Earning', bold); cell(n + 1, 1, rs(totalEarn), bold); cell(n + 1, 2, 'Total Deduction', bold); cell(n + 1, 3, rs(totalDed), bold)
  y = bottom - 22

  // net pay
  text(page, 'Net Pay', L, y, bold, 12)
  text(page, `Rs. ${rs(s.netPay) === '-' ? '0/-' : rs(s.netPay)}`, R, y, bold, 13, { align: 'right' })
  y -= 14
  text(page, rupeesInWords(s.netPay), L, y, reg, 9, { color: grey, maxWidth: tw })
  y -= 16
  const notes = [
    Number(s.lopDays) ? `Paid for ${days(Number(s.paidDays))} of ${s.monthDays} days (${days(Number(s.lopDays))} day${Number(s.lopDays) === 1 ? '' : 's'} without pay); the month's full salary is ${rs(s.gross)}.` : null,
    s.adjustNote ? `Note: ${s.adjustNote}` : null,
  ].filter((x): x is string => !!x)
  for (const t of notes) { text(page, t, L, y, reg, 8.5, { color: grey, maxWidth: tw }); y -= 12 }

  // the stamp and signature at the foot, on the right
  const footY = 42 * MM
  if (stamp) {
    const sw = 42 * MM, sh = Math.min(30 * MM, (stamp.height / stamp.width) * sw)
    page.drawImage(stamp, { x: R - sw, y: footY + 6, width: sw, height: sh })
  }
  text(page, 'Authorised Signatory', R, footY, bold, 9.5, { align: 'right' })
  const issued = s.lockedAt ? new Date(s.lockedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' }) : null
  text(page, issued ? `Issued ${issued}` : 'Draft: not final until the month’s payroll is locked.', L, footY, reg, 8.5, { color: grey })
  return doc.save()
}
