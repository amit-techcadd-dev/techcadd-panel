import 'server-only'
// Server-generated PDFs for receipts and certificates (the HTML pages remain for on-screen printing).
// Unicode fonts (lib/pdf-fonts.ts): amounts carry "₹" and Punjabi / Hindi names print as written.
import { LineCapStyle, PDFDocument, rgb, type PDFImage, type PDFPage, type RGB } from 'pdf-lib'
import { embedFaces, inrPdf, type Face } from '@/lib/pdf-fonts'
import QRCode from 'qrcode'
import { arcLetters, durationText, fmtCertDate, ring, rosette, SEAL_TOP } from '@/lib/cert-art'
import { qrPath, type CertFont, type CertOp } from '@/lib/cert-course'
import { rupeesInWords } from '@/lib/money'
import { paymentChannel } from '@/modules/fees/plan'
import type { ReceiptView } from '@/modules/fees/service'

const MM = 72 / 25.4
const rs = inrPdf
const hex = (h: string): RGB => rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255)

function drawQr(page: PDFPage, text: string, x: number, y: number, size: number, color = rgb(0.07, 0.09, 0.15)) {
  const qr = QRCode.create(text, { errorCorrectionLevel: 'M' })
  const n = qr.modules.size
  const cell = size / n
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++)
      if (qr.modules.get(r, c)) page.drawRectangle({ x: x + c * cell, y: y + size - (r + 1) * cell, width: cell + 0.05, height: cell + 0.05, color })
}

function text(page: PDFPage, s: string, x: number, y: number, font: Face, size: number, opts: { color?: RGB; align?: 'left' | 'center' | 'right'; maxWidth?: number } = {}) {
  let str = s
  if (opts.maxWidth && font.widthOfTextAtSize(str, size) > opts.maxWidth) {
    while (str.length > 1 && font.widthOfTextAtSize(str + '...', size) > opts.maxWidth) str = [...str].slice(0, -1).join('')
    str += '...'
  }
  const w = font.widthOfTextAtSize(str, size)
  const dx = opts.align === 'center' ? -w / 2 : opts.align === 'right' ? -w : 0
  font.draw(page, str, { x: x + dx, y, size, color: opts.color ?? rgb(0.07, 0.09, 0.15) })
}

/** A5 landscape fee receipt, same content as the printable page. */
export async function receiptPdf(r: ReceiptView, verifyUrl: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.setTitle(`Receipt ${r.receiptNo}`); doc.setAuthor('techcadd'); doc.setCreator('techcadd ERP')
  const page = doc.addPage([210 * MM, 148 * MM])
  const { width: W, height: H } = page.getSize()
  const { sans: reg, sansBold: bold, sansItalic: ital } = await embedFaces(doc, ['sans', 'sansBold', 'sansItalic'])
  const grey = rgb(0.42, 0.45, 0.5)
  const L = 12 * MM, R = W - 12 * MM
  let y = H - 16 * MM

  const channel = paymentChannel(r.mode)
  const online = channel === 'online'
  // Watermark, drawn first so that everything else is on top of it.
  if (r.reversal) {
    // a reversed payment: the receipt is kept, plainly marked as no longer counting
    const word = r.reversal.kind === 'refund' ? 'REFUNDED' : 'CANCELLED'
    bold.draw(page, word, { x: W / 2 - 130, y: H / 2 - 60, size: 62, color: rgb(0.86, 0.15, 0.15), opacity: 0.28, rotate: 24 })
    text(page, `${word} ${new Date(r.reversal.at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })}: ${r.reversal.reason}`.slice(0, 140), L, 8 * MM, bold, 8, { color: rgb(0.7, 0.1, 0.2) })
  } else bold.draw(page, 'NON-REFUNDABLE', { x: W / 2 - 150, y: H / 2 - 75, size: 46, color: rgb(0.86, 0.15, 0.15), opacity: 0.09, rotate: 24 })

  text(page, 'techcadd', L, y, bold, 18)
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
      while (size > 7 && f.widthOfTextAtSize(v, size) > max) size -= 0.25
      text(page, v, x + 34 * MM, yy, f, size, { maxWidth: max })
      yy -= 15
    }
  }
  y -= 18
  rows([
    ['Received from', r.studentName, true], ['Registration ID', r.regNo], ['Course', r.course], ['Contact', r.phone],
    ['Mode of payment', r.mode + (r.txnRef ? ` (${online ? 'Txn' : channel === 'cheque' ? 'Chq' : 'Slip'} ${r.txnRef})` : '')],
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

export type CertPdfData = {
  name: string; course: string; branch: string; certNo: string; issuedAt: string; revoked: boolean
  department: string; joined: string; ended: string | null; durationWeeks: number | null; hours: number | null; modules: string[]; toolsLabel?: string
  signatures?: { course: PdfSigner[]; project: PdfSigner[] }
}

/** Text wrapped to a width, line by line from the top (y is the first line's baseline). Returns the y after the last line. */
function para(page: PDFPage, s: string, x: number, y: number, font: Face, size: number, width: number, lead: number, color: RGB) {
  const words = s.split(/\s+/)
  let line = ''
  for (const w of words) {
    const t = line ? `${line} ${w}` : w
    if (font.widthOfTextAtSize(t, size) > width && line) { font.draw(page, line, { x, y, size, color }); y -= lead; line = w } else line = t
  }
  if (line) { font.draw(page, line, { x, y, size, color }); y -= lead }
  return y
}

/** The techcadd seal, same as on the printable page: dotted edge, words round it, the name in the middle. (cx, cy in mm from the top-left.) */
function sealPdf(page: PDFPage, H: number, cx: number, cy: number, r: number, color: RGB, navy: RGB, sans: Face) {
  const at = (mmX: number, mmY: number) => ({ x: mmX * MM, y: H - mmY * MM })
  page.drawCircle({ ...at(cx, cy), size: r * MM, color: rgb(1, 1, 1), borderColor: color, borderWidth: 0.5 * MM })
  page.drawSvgPath(ring(cx, cy, r - 1.6, 64, 0.32), { x: 0, y: H, scale: MM, color })
  page.drawCircle({ ...at(cx, cy), size: (r - 3.2) * MM, borderColor: color, borderWidth: 0.35 * MM })
  page.drawCircle({ ...at(cx, cy), size: r * 0.52 * MM, borderColor: color, borderWidth: 0.6 * MM })
  const size = r * 0.12 * MM
  for (const l of arcLetters(SEAL_TOP, cx, cy, r - 5.6, Math.PI * 0.62, Math.PI * 2.38)) {
    const w = sans.widthOfTextAtSize(l.ch, size)
    const rad = (-l.deg * Math.PI) / 180
    // centre each letter on its point on the circle, turned to follow the circle
    const p = at(l.x, l.y)
    sans.draw(page, l.ch, { x: p.x - (w / 2) * Math.cos(rad) + (size / 3) * Math.sin(rad), y: p.y - (w / 2) * Math.sin(rad) - (size / 3) * Math.cos(rad), size, color, rotate: -l.deg })
  }
  text(page, 'techcadd', cx * MM, H - (cy - 1) * MM, sans, r * 0.19 * MM, { align: 'center', color: navy })
  text(page, 'CERTIFIED', cx * MM, H - (cy + r * 0.2) * MM, sans, r * 0.1 * MM, { align: 'center', color })
}

type PdfSigner = { image: string | null; name: string | null; title: string }
/** Signature blocks side by side from (x, lineY): the image above the line (or a blank line), the name and title below. */
async function signersPdf(doc: PDFDocument, page: PDFPage, list: PdfSigner[], x: number, lineY: number, font: Face, bold: Face, grey: RGB, ink: RGB) {
  for (const [i, s] of list.entries()) {
    const left = x + i * 70 * MM
    if (s.image) {
      const m = /^data:(image\/(?:png|jpeg));base64,(.+)$/.exec(s.image)
      if (m) {
        const bytes = Buffer.from(m[2], 'base64')
        const img = m[1] === 'image/png' ? await doc.embedPng(bytes) : await doc.embedJpg(bytes)
        const h = Math.min(14 * MM, (56 * MM * img.height) / img.width), w = (h * img.width) / img.height
        page.drawImage(img, { x: left, y: lineY + 1 * MM, width: w, height: h })
      }
    }
    page.drawLine({ start: { x: left, y: lineY }, end: { x: left + 58 * MM, y: lineY }, thickness: 0.7, color: hex('#6b7280') })
    let ty = lineY - 4.2 * MM
    if (s.name) { text(page, s.name, left, ty, bold, 8.5, { color: ink, maxWidth: 58 * MM }); ty -= 3.8 * MM }
    text(page, s.title, left, ty, font, 8, { color: grey, maxWidth: 58 * MM })
  }
}

const certLogo = async (doc: PDFDocument) => {
  const { readFile } = await import('fs/promises')
  const { join } = await import('path')
  return doc.embedPng(await readFile(join(process.cwd(), 'public', 'tce-logo.png')))
}

/**
 * The certificate as a PDF, in the same two designs as the printable page: the course completion certificate
 * (kind 'course') or the project certificate (kind 'project'). A revoked one carries a REVOKED watermark.
 */
/** Draws the course completion layout (lib/cert-course.ts) on an A4 landscape page: the same shapes as the page's SVG. */
async function drawCertOps(doc: PDFDocument, page: PDFPage, ops: CertOp[]) {
  const H = page.getHeight()
  const faces = await embedFaces(doc, ['light', 'regular', 'medium', 'semibold', 'bold', 'extrabold'] as CertFont[])
  const images = new Map<string, PDFImage>()
  const image = async (src: string) => {
    if (!images.has(src)) {
      const m = /^data:(image\/(?:png|jpeg));base64,(.+)$/.exec(src)
      if (m) images.set(src, m[1] === 'image/png' ? await doc.embedPng(Buffer.from(m[2], 'base64')) : await doc.embedJpg(Buffer.from(m[2], 'base64')))
      else if (/^\/[\w/.-]+\.(png|jpe?g)$/.test(src)) {
        const { readFile } = await import('fs/promises')
        const { join } = await import('path')
        const bytes = await readFile(join(process.cwd(), 'public', ...src.slice(1).split('/')))
        images.set(src, /\.png$/.test(src) ? await doc.embedPng(bytes) : await doc.embedJpg(bytes))
      } else return null // a format the PDF cannot hold: left out, as a blank space to sign by hand
    }
    return images.get(src)!
  }
  const svg = (d: string, o: { color?: RGB; borderColor?: RGB; borderWidth?: number; opacity?: number; borderOpacity?: number; borderLineCap?: LineCapStyle }) => page.drawSvgPath(d, { x: 0, y: H, scale: MM, ...o })
  for (const o of ops) {
    if (o.k === 'path') {
      svg(o.d, {
        ...(o.fill ? { color: hex(o.fill), opacity: o.opacity } : {}),
        ...(o.stroke ? { borderColor: hex(o.stroke), borderWidth: o.sw, borderOpacity: o.opacity, ...(o.round ? { borderLineCap: LineCapStyle.Round } : {}) } : {}),
      })
    } else if (o.k === 'text') {
      const f = faces[o.font], size = o.size * MM, color = hex(o.fill)
      if (!o.track) f.draw(page, o.s, { x: o.x * MM, y: H - o.y * MM, size, color })
      else { let x = o.x * MM; for (const ch of o.s) { f.draw(page, ch, { x, y: H - o.y * MM, size, color }); x += f.widthOfTextAtSize(ch, size) + o.track * size } }
    } else if (o.k === 'glyph') {
      // centred on (x, y) and turned: the same offset (-w/2, +0.35 size) the page uses, rotated
      const f = faces[o.font], size = o.size * MM, rad = (o.rot * Math.PI) / 180
      const dx = -o.w / 2, dy = o.size * 0.35
      const x = o.x + dx * Math.cos(rad) - dy * Math.sin(rad), y = o.y + dx * Math.sin(rad) + dy * Math.cos(rad)
      f.draw(page, o.ch, { x: x * MM, y: H - y * MM, size, color: hex(o.fill), rotate: -o.rot })
    } else if (o.k === 'img') {
      const img = await image(o.src)
      if (!img) continue
      const s = Math.min(o.w / img.width, o.h / img.height), w = img.width * s, h = img.height * s
      page.drawImage(img, { x: (o.x + (o.w - w) / 2) * MM, y: H - (o.y + o.h) * MM, width: w * MM, height: h * MM })
    } else if (o.k === 'qr') svg(qrPath(o.text, o.x, o.y, o.size), { color: hex(o.fill) })
  }
}

export async function certificatePdf(v: CertPdfData, _hash: string, verifyUrl: string, kind: 'course' | 'project' = 'course', ops: CertOp[] = []): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.setTitle(`${kind === 'project' ? 'Project certificate' : 'Certificate'} ${v.certNo}`); doc.setAuthor('techcadd'); doc.setCreator('techcadd ERP')
  const page = doc.addPage([297 * MM, 210 * MM])
  const { width: W, height: H } = page.getSize()
  const { serif, sans, sansBold: sansB } = await embedFaces(doc, ['serif', 'sans', 'sansBold'])
  const logo = await certLogo(doc)
  const navy = hex('#1f2a6b'), ink = hex('#2b2f38'), grey = hex('#555b66'), link = hex('#1d4ed8')
  const y = (mm: number) => H - mm * MM // from the top, in mm
  const svg = (d: string, opts: { color?: RGB; borderColor?: RGB; borderWidth?: number; opacity?: number; borderOpacity?: number }) => page.drawSvgPath(d, { x: 0, y: H, scale: MM, ...opts })
  const span = [fmtCertDate(v.joined), fmtCertDate(v.ended ?? v.issuedAt)].filter(Boolean).join(' - ')
  const dur = durationText(v.durationWeeks, v.hours)

  if (kind === 'course') {
    await drawCertOps(doc, page, ops)
  } else {
    const pattern = hex('#9db7e0')
    page.drawRectangle({ x: 0, y: 0, width: 72 * MM, height: H, color: hex('#eef3f9') })
    svg('M14,0 H58 V64 L36,76 L14,64 Z', { color: navy })
    page.drawRectangle({ x: 0, y: y(84), width: 72 * MM, height: 10 * MM, color: hex('#3b4a7a') })
    text(page, 'PROJECT CERTIFICATE', 36 * MM, y(80.4), sansB, 9.5, { align: 'center', color: rgb(1, 1, 1) })
    sealPdf(page, H, 36, 34, 19, navy, navy, sansB)
    for (const d of rosette(205, 112, 70, 34, 72)) svg(d, { borderColor: pattern, borderWidth: 0.13, borderOpacity: 0.5 })
    for (const d of rosette(205, 112, 40, 70, 48)) svg(d, { borderColor: pattern, borderWidth: 0.13, borderOpacity: 0.4 })
    page.drawCircle({ x: 205 * MM, y: y(112), size: 14 * MM, color: rgb(1, 1, 1) })

    // the side column: the course and its details
    let fy = 96
    const facts: [string, string][] = [['Course', v.course], ['Department', v.department], ...(dur ? [['Duration', dur] as [string, string]] : []), ...(span ? [['Period', span] as [string, string]] : []), ['Branch', `techcadd, ${v.branch}`]]
    for (const [k, val] of facts) {
      text(page, k, 8 * MM, y(fy), sansB, 7.8, { color: hex('#273049') })
      fy = (H - para(page, val, 8 * MM, y(fy + 3.6), sans, 7.8, 58 * MM, 10, hex('#273049'))) / MM + 2.2
    }
    if (v.modules.length) {
      text(page, v.toolsLabel ?? 'Modules', 8 * MM, y(fy), sansB, 7.8, { color: hex('#273049') })
      for (const m of v.modules.slice(0, 8)) { fy += 3.6; text(page, m, 8 * MM, y(fy), sans, 7.8, { color: hex('#273049'), maxWidth: 58 * MM }) }
    }

    const lw = 62 * MM, lh = lw * (logo.height / logo.width)
    page.drawRectangle({ x: 84 * MM, y: y(14) - lh - 8 * MM, width: lw + 10 * MM, height: lh + 8 * MM, color: rgb(1, 1, 1), borderColor: hex('#e2e6ee'), borderWidth: 0.8 })
    page.drawImage(logo, { x: 89 * MM, y: y(14) - lh - 4 * MM, width: lw, height: lh })
    text(page, fmtCertDate(v.issuedAt), 84 * MM, y(62), sans, 9.5, { color: grey })
    text(page, v.name, 84 * MM, y(72), sansB, 18, { color: ink, maxWidth: 170 * MM })
    text(page, 'has successfully completed the project work of the course', 84 * MM, y(79), sans, 9.5, { color: grey })
    const after = para(page, v.course, 84 * MM, y(92), sansB, 26, 120 * MM, 30, hex('#1f2433'))
    para(page, 'Students who earn the techcadd Project Certificate have planned, built and presented a practical project using the skills of this course, under the guidance of their techcadd trainers. The project was reviewed and approved before this certificate was issued.',
      84 * MM, after - 8, sans, 9.2, 112 * MM, 13.5, grey)
    await signersPdf(doc, page, v.signatures?.project ?? [], 84 * MM, 36 * MM, sans, sansB, grey, ink)
    para(page, `This certificate is issued by techcadd, ${v.branch}, for project work done during the course named above. It does not confer a university degree or academic credit.`, 84 * MM, 20 * MM, sans, 6, 95 * MM, 8, hex('#6b7280'))

    drawQr(page, verifyUrl, W - 32 * MM, 12 * MM, 18 * MM)
    const R = W - 35 * MM
    text(page, `Certificate no. ${v.certNo}-P`, R, 26 * MM, sans, 7.6, { align: 'right', color: ink })
    text(page, 'Verify this certificate at:', R, 21.5 * MM, sans, 7.6, { align: 'right', color: grey })
    text(page, verifyUrl, R, 17 * MM, sans, 7.6, { align: 'right', color: link, maxWidth: 80 * MM })
  }

  if (v.revoked) {
    const red = rgb(0.86, 0.15, 0.15)
    sansB.draw(page, 'REVOKED', { x: W / 2 - 105 * MM, y: H / 2 - 45 * MM, size: 120, color: red, opacity: 0.22, rotate: 20 })
  }
  return doc.save()
}
