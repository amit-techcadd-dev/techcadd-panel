import 'server-only'
// A payslip as an A4 PDF (pdf-lib, the Unicode fonts of lib/pdf-fonts.ts so "₹" and names print as written).
import { PDFDocument, rgb, type PDFPage, type RGB } from 'pdf-lib'
import { embedFaces, inrPdf, type Face } from '@/lib/pdf-fonts'
import { rupeesInWords } from '@/lib/money'
import type { PayslipView } from '@/modules/hr/payroll'

const MM = 72 / 25.4
const ink = rgb(0.07, 0.09, 0.15), grey = rgb(0.42, 0.45, 0.5), line = rgb(0.86, 0.88, 0.91), band = rgb(0.95, 0.96, 0.98)

function text(page: PDFPage, s: string, x: number, y: number, font: Face, size: number, opts: { color?: RGB; align?: 'left' | 'right' | 'center'; maxWidth?: number } = {}) {
  let str = s
  if (opts.maxWidth && font.widthOfTextAtSize(str, size) > opts.maxWidth) {
    while (str.length > 1 && font.widthOfTextAtSize(str + '...', size) > opts.maxWidth) str = [...str].slice(0, -1).join('')
    str += '...'
  }
  const w = font.widthOfTextAtSize(str, size)
  font.draw(page, str, { x: x - (opts.align === 'right' ? w : opts.align === 'center' ? w / 2 : 0), y, size, color: opts.color ?? ink })
}

export const monthLabel = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const days = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1))

export async function payslipPdf(s: PayslipView): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.setTitle(`Payslip ${s.empCode} ${s.month}`); doc.setAuthor('techcadd'); doc.setCreator('techcadd ERP')
  const page = doc.addPage([210 * MM, 297 * MM])
  const { width: W, height: H } = page.getSize()
  const { sans: reg, sansBold: bold } = await embedFaces(doc, ['sans', 'sansBold'])
  const L = 16 * MM, R = W - 16 * MM
  let y = H - 20 * MM

  if (!s.released) bold.draw(page, 'DRAFT', { x: W / 2 - 110, y: H / 2 - 40, size: 90, color: rgb(0.86, 0.15, 0.15), opacity: 0.12, rotate: 30 })

  text(page, 'techcadd', L, y, bold, 20)
  text(page, 'PAYSLIP', R, y, bold, 15, { align: 'right' })
  y -= 15
  text(page, s.branchName, L, y, bold, 10.5)
  text(page, monthLabel(s.month), R, y, reg, 10.5, { align: 'right' })
  y -= 12
  if (s.branchAddress) text(page, s.branchAddress, L, y, reg, 8.5, { color: grey, maxWidth: 120 * MM })
  if (s.branchPhone) text(page, `Ph: ${s.branchPhone}`, R, y, reg, 8.5, { align: 'right', color: grey })
  y -= 9
  page.drawLine({ start: { x: L, y }, end: { x: R, y }, thickness: 1.5, color: ink })
  y -= 18

  // who, and the days
  const pairs = (items: [string, string][], x: number, top: number, w: number) => {
    let yy = top
    for (const [k, v] of items) { text(page, k, x, yy, reg, 9, { color: grey }); text(page, v, x + 34 * MM, yy, bold, 9.5, { maxWidth: w - 34 * MM }); yy -= 14 }
    return yy
  }
  const half = (R - L) / 2
  const yl = pairs([['Employee', s.name], ['Employee code', s.empCode], ['Designation', s.designation ?? '-'], ['Department', s.department ?? '-']], L, y, half - 6)
  const yr = pairs([['Pay days', days(s.monthDays)], ['Paid days', days(Number(s.paidDays))], ['Loss of pay days', days(Number(s.lopDays))], ['Days present', days(Number(s.presentDays))]], L + half + 6, y, half - 6)
  y = Math.min(yl, yr) - 6

  // what made the loss of pay
  const why = [
    Number(s.absentDays) && `Absent ${days(Number(s.absentDays))}`, Number(s.unpaidLeaveDays) && `Unpaid leave ${days(Number(s.unpaidLeaveDays))}`,
    s.halfDays && `Half days ${s.halfDays}`, s.shortDays && `Short days ${s.shortDays}`, Number(s.lateLopDays) && `Late days ${s.lateDays} (${days(Number(s.lateLopDays))} day)`,
    s.notEmployedDays && `Not yet joined / left ${s.notEmployedDays}`, Number(s.paidLeaveDays) && `Paid leave ${days(Number(s.paidLeaveDays))} (paid)`,
  ].filter(Boolean).join('  ·  ')
  if (why) { text(page, why, L, y, reg, 8.5, { color: grey, maxWidth: R - L }); y -= 16 }

  // earnings | deductions
  const colW = (R - L - 8) / 2, xE = L, xD = L + colW + 8
  const rowH = 17
  page.drawRectangle({ x: xE, y: y - 5, width: colW, height: rowH, color: band })
  page.drawRectangle({ x: xD, y: y - 5, width: colW, height: rowH, color: band })
  text(page, 'Earnings', xE + 6, y, bold, 9.5); text(page, 'Full month', xE + colW - 70, y, bold, 8.5, { align: 'right', color: grey }); text(page, 'Earned', xE + colW - 6, y, bold, 9.5, { align: 'right' })
  text(page, 'Deductions', xD + 6, y, bold, 9.5); text(page, 'Amount', xD + colW - 6, y, bold, 9.5, { align: 'right' })
  y -= rowH + 2
  const earn: [string, number, number][] = [['Basic', s.basic, s.earnedBasic], ['HRA', s.hra, s.earnedHra], ['Allowances', s.allowances, s.earnedAllowances]]
  if (s.bonus) earn.push(['Bonus', 0, s.bonus])
  const ded: [string, number][] = ([['PF', s.pf], ['ESI', s.esi], ['Professional tax', s.profTax], ['TDS', s.tds], ['Other deduction', s.otherDeduction]] as [string, number][]).filter(([, v], i) => v || i < 2)
  const n = Math.max(earn.length, ded.length)
  for (let i = 0; i < n; i++) {
    const e = earn[i], d = ded[i]
    if (e) { text(page, e[0], xE + 6, y, reg, 9.5); if (e[1]) text(page, inrPdf(e[1]), xE + colW - 70, y, reg, 8.5, { align: 'right', color: grey }); text(page, inrPdf(e[2]), xE + colW - 6, y, reg, 9.5, { align: 'right' }) }
    if (d) { text(page, d[0], xD + 6, y, reg, 9.5); text(page, inrPdf(d[1]), xD + colW - 6, y, reg, 9.5, { align: 'right' }) }
    y -= rowH - 2
    page.drawLine({ start: { x: xE, y: y + 9 }, end: { x: xE + colW, y: y + 9 }, thickness: 0.5, color: line })
    page.drawLine({ start: { x: xD, y: y + 9 }, end: { x: xD + colW, y: y + 9 }, thickness: 0.5, color: line })
  }
  const totalDed = s.pf + s.esi + s.profTax + s.tds + s.otherDeduction
  text(page, 'Total earned', xE + 6, y, bold, 9.5); text(page, inrPdf(s.earned + s.bonus), xE + colW - 6, y, bold, 9.5, { align: 'right' })
  text(page, 'Total deductions', xD + 6, y, bold, 9.5); text(page, inrPdf(totalDed), xD + colW - 6, y, bold, 9.5, { align: 'right' })
  y -= 14
  if (s.lopAmount) { text(page, `Gross ${inrPdf(s.gross)} less loss of pay ${inrPdf(s.lopAmount)} (${days(Number(s.lopDays))} of ${s.monthDays} days)`, xE + 6, y, reg, 8.5, { color: grey }); y -= 12 }
  if (s.adjustNote) { text(page, `Note: ${s.adjustNote}`, xE + 6, y, reg, 8.5, { color: grey, maxWidth: R - L - 12 }); y -= 12 }
  y -= 10

  // net pay
  page.drawRectangle({ x: L, y: y - 26, width: R - L, height: 38, color: rgb(0.93, 0.95, 1), borderColor: rgb(0.29, 0.29, 0.96), borderWidth: 1 })
  text(page, 'Net pay', L + 10, y - 4, bold, 12)
  text(page, inrPdf(s.netPay), R - 10, y - 4, bold, 15, { align: 'right' })
  text(page, rupeesInWords(s.netPay), L + 10, y - 19, reg, 8.5, { color: grey, maxWidth: R - L - 20 })
  y -= 50

  const issued = s.lockedAt ? new Date(s.lockedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' }) : null
  text(page, issued ? `Issued ${issued}. This is a computer-made payslip and needs no signature.` : 'Draft: not final until the month’s payroll is locked.', L, y, reg, 8, { color: grey })
  return doc.save()
}
