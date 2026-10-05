import 'server-only'
// Server-generated PDFs for receipts and certificates (the HTML pages remain for on-screen printing).
// Built-in PDF fonts only: no font files to ship. They cannot draw "₹", so amounts print as "Rs.".
import { PDFDocument, rgb, StandardFonts, degrees, type PDFFont, type PDFPage, type RGB } from 'pdf-lib'
import QRCode from 'qrcode'
import { rupeesInWords } from '@/lib/money'
import { paymentChannel } from '@/modules/fees/plan'
import type { ReceiptView } from '@/modules/fees/service'

const MM = 72 / 25.4
const rs = (paise: number) => 'Rs. ' + (paise / 100).toLocaleString('en-IN', { minimumFractionDigits: paise % 100 ? 2 : 0 })
// WinAnsi (the built-in fonts' encoding) has no characters outside Latin-1: replace anything else rather than crash.
const safe = (s: string) => s.replace(/₹/g, 'Rs.').replace(/[‐-―]/g, '-').replace(/[^\x20-\x7e\xa0-\xff]/g, '?')
const hex = (h: string): RGB => rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255)

function drawQr(page: PDFPage, text: string, x: number, y: number, size: number, color = rgb(0.07, 0.09, 0.15)) {
  const qr = QRCode.create(text, { errorCorrectionLevel: 'M' })
  const n = qr.modules.size
  const cell = size / n
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++)
      if (qr.modules.get(r, c)) page.drawRectangle({ x: x + c * cell, y: y + size - (r + 1) * cell, width: cell + 0.05, height: cell + 0.05, color })
}

function text(page: PDFPage, s: string, x: number, y: number, font: PDFFont, size: number, opts: { color?: RGB; align?: 'left' | 'center' | 'right'; maxWidth?: number } = {}) {
  let str = safe(s)
  if (opts.maxWidth && font.widthOfTextAtSize(str, size) > opts.maxWidth) {
    while (str.length > 1 && font.widthOfTextAtSize(str + '...', size) > opts.maxWidth) str = str.slice(0, -1)
    str += '...'
  }
  const w = font.widthOfTextAtSize(str, size)
  const dx = opts.align === 'center' ? -w / 2 : opts.align === 'right' ? -w : 0
  page.drawText(str, { x: x + dx, y, size, font, color: opts.color ?? rgb(0.07, 0.09, 0.15) })
}

/** A5 landscape fee receipt, same content as the printable page. */
export async function receiptPdf(r: ReceiptView, verifyUrl: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.setTitle(`Receipt ${r.receiptNo}`); doc.setAuthor('Techcadd'); doc.setCreator('Techcadd ERP')
  const page = doc.addPage([210 * MM, 148 * MM])
  const { width: W, height: H } = page.getSize()
  const reg = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const ital = await doc.embedFont(StandardFonts.HelveticaOblique)
  const grey = rgb(0.42, 0.45, 0.5)
  const L = 12 * MM, R = W - 12 * MM
  let y = H - 16 * MM

  const channel = paymentChannel(r.mode)
  const online = channel === 'online'
  // Watermark, drawn first so that everything else is on top of it.
  page.drawText('NON-REFUNDABLE', { x: W / 2 - 150, y: H / 2 - 75, size: 46, font: bold, color: rgb(0.86, 0.15, 0.15), opacity: 0.09, rotate: degrees(24) })

  text(page, 'TECHCADD', L, y, bold, 18)
  text(page, online ? 'E-RECEIPT' : 'FEE RECEIPT', R, y, bold, 14, { align: 'right' })
  text(page, online ? 'ONLINE PAYMENT' : channel === 'cheque' ? 'OFFLINE - CHEQUE / DRAFT' : 'OFFLINE - CASH', R, y + 13, bold, 7, { align: 'right', color: online ? rgb(0.11, 0.31, 0.85) : grey })
  y -= 14
  text(page, r.branchName, L, y, bold, 10)
  text(page, `No. ${r.receiptNo}`, R, y, reg, 10, { align: 'right' })
  y -= 12
  if (r.branchAddress) { text(page, r.branchAddress, L, y, reg, 8.5, { color: grey, maxWidth: 110 * MM }) }
  text(page, `Date: ${new Date(r.paidAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' })}`, R, y, reg, 10, { align: 'right' })
  y -= 11
  const contact = [r.branchPhone && `Ph: ${r.branchPhone}`, r.gstin && `GSTIN: ${r.gstin}`].filter(Boolean).join('   ')
  if (contact) text(page, contact, L, y, reg, 8.5, { color: grey })
  y -= 8
  page.drawLine({ start: { x: L, y }, end: { x: R, y }, thickness: 1.5 })

  const rows = (items: [string, string, boolean?][], x: number, top: number) => {
    let yy = top
    for (const [k, v, strong] of items) {
      text(page, k, x, yy, reg, 9, { color: grey })
      const f = strong ? bold : reg, max = 56 * MM
      let size = 9.5 // long course names: shrink to fit first, cut only below 7pt
      while (size > 7 && f.widthOfTextAtSize(safe(v), size) > max) size -= 0.25
      text(page, v, x + 34 * MM, yy, f, size, { maxWidth: max })
      yy -= 15
    }
  }
  y -= 18
  rows([
    ['Received from', r.studentName, true], ['Registration ID', r.regNo], ['Course', r.course], ['Contact', r.phone],
    ['Mode of payment', r.mode + (r.txnRef ? ` (${online ? 'Txn' : channel === 'cheque' ? 'Chq' : 'Slip'} ${r.txnRef})` : '')],
    ...(r.manualSlipNo ? [['Paper slip no.', `${r.manualSlipNo} (this is its e-slip)`] as [string, string]] : []),
  ], L, y)
  rows([
    ['Total course fee', rs(r.charged)], ...(r.discounted > 0 ? [['Discount', '- ' + rs(r.discounted)] as [string, string]] : []),
    ['Paid till date', rs(r.paidToDate)], ['Balance after this', r.balanceAfter > 0 ? rs(r.balanceAfter) : 'Nil - fully paid', true],
  ], W / 2 + 4 * MM, y)

  const boxY = 30 * MM
  page.drawRectangle({ x: L, y: boxY, width: R - L, height: 24 * MM, color: rgb(0.953, 0.957, 0.965) })
  text(page, 'Amount received', L + 5 * MM, boxY + 18 * MM, reg, 8.5, { color: grey })
  text(page, rs(r.amount), L + 5 * MM, boxY + 10 * MM, bold, 18)
  text(page, rupeesInWords(r.amount), L + 5 * MM, boxY + 4 * MM, ital, 8.5, { maxWidth: 140 * MM })
  drawQr(page, verifyUrl, R - 23 * MM, boxY + 3 * MM, 18 * MM)
  text(page, 'Scan to verify', R - 14 * MM, boxY - 3.5 * MM, reg, 7, { color: grey, align: 'center' })

  text(page, `Received by: ${r.receivedBy ?? '-'}`, L, 16 * MM, reg, 8.5, { color: grey })
  text(page, `Fees once paid are non-refundable and non-transferable.${channel === 'cheque' ? ' Subject to the cheque / draft being cleared.' : ''}`, L, 12 * MM, bold, 8.5, { color: rgb(0.73, 0.11, 0.11) })
  if (online) {
    // an e-receipt is made by the system and carries no signature
    text(page, 'Computer-generated e-receipt for an online payment.', R, 16 * MM, reg, 8, { color: grey, align: 'right' })
    text(page, 'Valid without a signature; scan the code to verify it.', R, 12 * MM, reg, 8, { color: grey, align: 'right' })
  } else {
    page.drawLine({ start: { x: R - 50 * MM, y: 17 * MM }, end: { x: R, y: 17 * MM }, thickness: 0.8 })
    text(page, 'Authorised signatory', R - 25 * MM, 12.5 * MM, reg, 8.5, { align: 'center' })
  }
  return doc.save()
}

export type CertPdfData = { name: string; course: string; branch: string; certNo: string; issuedAt: string; revoked: boolean }

// Same three looks as the printable page, picked from the certificate's own hash.
const CERT_THEMES = [
  { bg: '#fffdf5', frame: '#b8892b', accent: '#8a6414', ink: '#2b2110' },
  { bg: '#f6f9ff', frame: '#1e3a8a', accent: '#1d4ed8', ink: '#0f1d44' },
  { bg: '#f5fbf7', frame: '#0f766e', accent: '#047857', ink: '#0b2e2a' },
]

/** A4 landscape certificate with its verification QR; a revoked one carries a REVOKED watermark. */
export async function certificatePdf(v: CertPdfData, hash: string, verifyUrl: string): Promise<Uint8Array> {
  const t = CERT_THEMES[parseInt(hash.slice(0, 2), 16) % CERT_THEMES.length]
  const [bg, frame, accent, ink] = [hex(t.bg), hex(t.frame), hex(t.accent), hex(t.ink)]
  const doc = await PDFDocument.create()
  doc.setTitle(`Certificate ${v.certNo}`); doc.setAuthor('Techcadd'); doc.setCreator('Techcadd ERP')
  const page = doc.addPage([297 * MM, 210 * MM])
  const { width: W, height: H } = page.getSize()
  const serif = await doc.embedFont(StandardFonts.TimesRoman)
  const serifB = await doc.embedFont(StandardFonts.TimesRomanBold)
  const serifI = await doc.embedFont(StandardFonts.TimesRomanItalic)
  const sans = await doc.embedFont(StandardFonts.HelveticaBold)
  const cx = W / 2

  page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: bg })
  page.drawRectangle({ x: 8 * MM, y: 8 * MM, width: W - 16 * MM, height: H - 16 * MM, borderColor: frame, borderWidth: 2.2 * MM / 2 })
  page.drawRectangle({ x: 11 * MM, y: 11 * MM, width: W - 22 * MM, height: H - 22 * MM, borderColor: frame, borderWidth: 0.6 })
  page.drawRectangle({ x: 17 * MM, y: 17 * MM, width: W - 34 * MM, height: H - 34 * MM, borderColor: frame, borderWidth: 0.4, borderOpacity: 0.6 })

  text(page, 'T E C H C A D D', cx, H - 32 * MM, sans, 11, { align: 'center', color: accent })
  text(page, 'INSTITUTE OF TECHNOLOGY', cx, H - 37 * MM, sans, 7.5, { align: 'center', color: accent })
  text(page, 'Certificate', cx, H - 62 * MM, serif, 44, { align: 'center', color: frame })
  text(page, 'O F   C O M P L E T I O N', cx, H - 71 * MM, serif, 12, { align: 'center', color: accent })
  text(page, 'This is to certify that', cx, H - 92 * MM, serifI, 13, { align: 'center', color: ink })
  text(page, v.name, cx, H - 108 * MM, serifI, 32, { align: 'center', color: ink, maxWidth: 200 * MM })
  page.drawLine({ start: { x: cx - 70 * MM, y: H - 111 * MM }, end: { x: cx + 70 * MM, y: H - 111 * MM }, thickness: 1, color: frame })
  text(page, 'has successfully completed the course', cx, H - 121 * MM, serifI, 13, { align: 'center', color: ink })
  text(page, v.course, cx, H - 133 * MM, serifB, 20, { align: 'center', color: ink, maxWidth: 220 * MM })
  text(page, `at Techcadd, ${v.branch}`, cx, H - 142 * MM, serif, 12, { align: 'center', color: ink })

  const issued = new Date(v.issuedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' })
  text(page, `Certificate no.  ${v.certNo}`, 30 * MM, 34 * MM, serif, 10.5, { color: ink })
  text(page, `Issued on  ${issued}`, 30 * MM, 28 * MM, serif, 10.5, { color: ink })
  page.drawCircle({ x: cx, y: 36 * MM, size: 10 * MM, color: frame })
  page.drawCircle({ x: cx, y: 36 * MM, size: 11.5 * MM, borderColor: frame, borderWidth: 0.8 })
  text(page, 'VERIFIED', cx, 37 * MM, sans, 7, { align: 'center', color: rgb(1, 1, 1) })
  text(page, 'AWARD', cx, 33.5 * MM, sans, 7, { align: 'center', color: rgb(1, 1, 1) })
  drawQr(page, verifyUrl, W - 50 * MM, 26 * MM, 20 * MM, ink)
  text(page, 'Scan to verify', W - 40 * MM, 22 * MM, serif, 8, { align: 'center', color: ink })

  if (v.revoked) {
    const red = rgb(0.86, 0.15, 0.15)
    page.drawText('REVOKED', { x: cx - 105 * MM, y: H / 2 - 45 * MM, size: 120, font: sans, color: red, opacity: 0.22, rotate: degrees(20) })
  }
  return doc.save()
}
