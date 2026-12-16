import 'server-only'
// The student membership card as a PDF at its real size (85.6 × 54 mm): the front on page 1, the back on page 2, laid
// out as components/id-card.tsx draws it on screen. A change to the card's look belongs in both files.
import { LineCapStyle, PDFDocument, PDFName, PDFOperator, PDFOperatorNames, popGraphicsState, pushGraphicsState, rgb, type PDFImage, type PDFPage, type RGB } from 'pdf-lib'
import { qrPath } from '@/lib/cert-course'
import { CARD, cardDay, type IdCardData } from '@/lib/id-card'
import { embedFaces, type Face } from '@/lib/pdf-fonts'

const MM = 72 / 25.4, W = 85.6, H = 54
const hex = (h: string): RGB => rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255)
const BLUE = hex('#2f49c9'), NAVY = hex('#1c2f8f'), DEEP = hex('#16246e'), INK = hex('#141a33'), GREY = hex('#8a90a8'), BODY = hex('#2d3554'), WHITE = rgb(1, 1, 1)

// the card's icons (lucide, 24 × 24, drawn as 2-wide strokes)
const ICON = {
  user: 'M7 8a5 5 0 1 0 10 0a5 5 0 1 0 -10 0M20 21a8 8 0 0 0 -16 0',
  book: 'M12 7v14M3 18a1 1 0 0 1 -1 -1V4a1 1 0 0 1 1 -1h5a4 4 0 0 1 4 4a4 4 0 0 1 4 -4h5a1 1 0 0 1 1 1v13a1 1 0 0 1 -1 1h-6a3 3 0 0 0 -3 3a3 3 0 0 0 -3 -3z',
  hash: 'M4 9L20 9M4 15L20 15M10 3L8 21M16 3L14 21',
  calendar: 'M8 2v4M16 2v4M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2zM3 10h18M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01M16 18h.01',
  badge: 'M3.85 8.62a4 4 0 0 1 4.78 -4.77a4 4 0 0 1 6.74 0a4 4 0 0 1 4.78 4.78a4 4 0 0 1 0 6.74a4 4 0 0 1 -4.77 4.78a4 4 0 0 1 -6.75 0a4 4 0 0 1 -4.78 -4.77a4 4 0 0 1 0 -6.76zM9 12l2 2l4 -4',
  pin: 'M20 10c0 4.993 -5.539 10.193 -7.399 11.799a1 1 0 0 1 -1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0M9 10a3 3 0 1 0 6 0a3 3 0 1 0 -6 0',
  cap: 'M21.42 10.922a1 1 0 0 0 -.019 -1.838L12.83 5.18a2 2 0 0 0 -1.66 0L2.6 9.08a1 1 0 0 0 0 1.832l8.57 3.908a2 2 0 0 0 1.66 0zM22 10v6M6 12.5V16a6 3 0 0 0 12 0v-3.5',
  bulb: 'M15 14c.2 -1 .7 -1.7 1.5 -2.5c1 -.9 1.5 -2.2 1.5 -3.5a6 6 0 0 0 -12 0c0 1 .2 2.2 1.5 3.5c.7 .7 1.3 1.5 1.5 2.5M9 18h6M10 22h4',
  users: 'M16 21v-2a4 4 0 0 0 -4 -4h-6a4 4 0 0 0 -4 4v2M16 3.128a4 4 0 0 1 0 7.744M22 21v-2a4 4 0 0 0 -3 -3.87M5 7a4 4 0 1 0 8 0a4 4 0 1 0 -8 0',
  case: 'M16 20V4a2 2 0 0 0 -2 -2h-4a2 2 0 0 0 -2 2v16M4 6h16a2 2 0 0 1 2 2v10a2 2 0 0 1 -2 2h-16a2 2 0 0 1 -2 -2v-10a2 2 0 0 1 2 -2z',
}
const PROMISE_ICONS = [ICON.cap, ICON.bulb, ICON.users, ICON.case]

type TextOpts = { color?: RGB; track?: number; align?: 'left' | 'center' | 'right'; opacity?: number }

/** One side of the card; every measure in mm from the top left corner. */
class Side {
  constructor(private doc: PDFDocument, private page: PDFPage) {}

  width(s: string, f: Face, size: number, track = 0) { return f.widthOfTextAtSize(s, size) + track * Math.max(0, [...s].length - 1) }

  /** A line of text whose middle (of the capitals) is at cy. */
  text(s: string, x: number, cy: number, f: Face, size: number, o: TextOpts = {}) {
    const w = this.width(s, f, size, o.track)
    let at = x - (o.align === 'center' ? w / 2 : o.align === 'right' ? w : 0)
    const y = (H - cy - size * 0.357) * MM
    for (const part of o.track ? [...s] : [s]) {
      f.draw(this.page, part, { x: at * MM, y, size: size * MM, color: o.color ?? INK, opacity: o.opacity })
      at += f.widthOfTextAtSize(part, size) + (o.track ?? 0)
    }
  }

  rect(x: number, y: number, w: number, h: number, color: RGB, opacity?: number) { this.page.drawRectangle({ x: x * MM, y: (H - y - h) * MM, width: w * MM, height: h * MM, color, opacity }) }

  round(x: number, y: number, w: number, h: number, r: number, o: { color?: RGB; border?: RGB; line?: number }) {
    const d = `M${r} 0H${w - r}A${r} ${r} 0 0 1 ${w} ${r}V${h - r}A${r} ${r} 0 0 1 ${w - r} ${h}H${r}A${r} ${r} 0 0 1 0 ${h - r}V${r}A${r} ${r} 0 0 1 ${r} 0Z`
    this.page.drawSvgPath(d, { x: x * MM, y: (H - y) * MM, scale: MM, color: o.color, borderColor: o.border, borderWidth: o.border ? o.line : undefined })
  }

  circle(cx: number, cy: number, r: number, o: { color?: RGB; border?: RGB; line?: number; borderOpacity?: number }) {
    this.page.drawCircle({ x: cx * MM, y: (H - cy) * MM, size: r * MM, color: o.color, borderColor: o.border, borderWidth: o.line ? o.line * MM : undefined, borderOpacity: o.borderOpacity })
  }

  icon(d: string, cx: number, cy: number, size: number, color: RGB = WHITE) {
    this.page.drawSvgPath(d, { x: (cx - size / 2) * MM, y: (H - cy + size / 2) * MM, scale: (size / 24) * MM, borderColor: color, borderWidth: 2, borderLineCap: LineCapStyle.Round })
  }

  path(d: string, color: RGB) { this.page.drawSvgPath(d, { x: 0, y: H * MM, scale: MM, color }) }

  image(img: PDFImage, x: number, y: number, w: number, h: number) { this.page.drawImage(img, { x: x * MM, y: (H - y - h) * MM, width: w * MM, height: h * MM }) }

  /** A full-width band in the card's blue gradient (CSS linear-gradient(120deg, DEEP, NAVY)). */
  band(y: number, h: number) {
    const a = (120 * Math.PI) / 180, dx = Math.sin(a), dy = -Math.cos(a) // dy downwards
    const half = (W * Math.abs(dx) + h * Math.abs(dy)) / 2, cx = W / 2, cy = y + h / 2
    const rgbOf = (c: RGB) => [c.red, c.green, c.blue]
    const shading = this.doc.context.register(this.doc.context.obj({
      ShadingType: 2, ColorSpace: 'DeviceRGB', Extend: [true, true],
      Coords: [(cx - dx * half) * MM, (H - cy + dy * half) * MM, (cx + dx * half) * MM, (H - cy - dy * half) * MM],
      Function: { FunctionType: 2, Domain: [0, 1], C0: rgbOf(DEEP), C1: rgbOf(NAVY), N: 1 },
    }))
    const name = PDFName.of(`Band${Math.round(y * 10)}`)
    const res = this.page.node.Resources()!
    const key = PDFName.of('Shading')
    if (!res.has(key)) res.set(key, this.doc.context.obj({}))
    ;(res.lookup(key) as unknown as { set: (k: PDFName, v: unknown) => void }).set(name, shading)
    const n = (v: number) => (v * MM).toFixed(3)
    this.page.pushOperators(
      pushGraphicsState(),
      PDFOperator.of(PDFOperatorNames.AppendRectangle, [n(0), n(H - y - h), n(W), n(h)]),
      PDFOperator.of(PDFOperatorNames.ClipNonZero), PDFOperator.of(PDFOperatorNames.EndPath),
      PDFOperator.of('sh' as PDFOperatorNames, [name]),
      popGraphicsState(),
    )
  }

  /** Words wrapped to a width; a single word wider than it is broken. */
  wrap(s: string, f: Face, size: number, max: number, track = 0): string[] {
    const lines: string[] = []
    let line = ''
    for (const word of s.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word
      if (this.width(next, f, size, track) <= max) { line = next; continue }
      if (line) lines.push(line)
      line = ''
      for (const ch of word) {
        if (line && this.width(line + ch, f, size, track) > max) { lines.push(line); line = '' }
        line += ch
      }
    }
    if (line) lines.push(line)
    return lines
  }

  /** The text cut with "..." when it is wider than max. */
  fit(s: string, f: Face, size: number, max: number) {
    if (this.width(s, f, size) <= max) return s
    const ch = [...s]
    while (ch.length > 1 && this.width(`${ch.join('')}...`, f, size) > max) ch.pop()
    return `${ch.join('').trimEnd()}...`
  }
}

/** The logo in white, as on the card's blue bands (the file is the coloured one). */
let logo: Promise<Buffer> | null = null
const whiteLogo = () => (logo ??= (async () => {
  const { readFile } = await import('fs/promises')
  const { join } = await import('path')
  const { PNG } = await import('pngjs')
  const png = PNG.sync.read(await readFile(join(process.cwd(), 'public', 'tce-logo.png')))
  for (let i = 0; i < png.data.length; i += 4) png.data[i] = png.data[i + 1] = png.data[i + 2] = 255
  return PNG.sync.write(png)
})().catch((e) => { logo = null; throw e }))

const PHOTO = { x: 58.4, y: 13.6, w: 26, h: 24.4 }
/** The photo (JPEG, PNG or WEBP) turned upright and cut to its frame, keeping the top; null when it cannot be read. */
async function photoJpeg(bytes: Uint8Array): Promise<Buffer | null> {
  try {
    const { default: sharp } = await import('sharp')
    const px = (mm: number) => Math.round((mm / 25.4) * 600) // 600 dpi
    return await sharp(bytes).rotate().resize(px(PHOTO.w), px(PHOTO.h), { fit: 'cover', position: 'top' }).flatten({ background: '#eef0f8' }).jpeg({ quality: 90 }).toBuffer()
  } catch (e) {
    console.error('ID card PDF: the photo could not be read', e)
    return null
  }
}

export async function idCardPdf(v: IdCardData, o: { photo: Uint8Array | null; verifyUrl: string }): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.setTitle(`ID card ${v.regNo} - ${v.name}`); doc.setAuthor('techcadd'); doc.setCreator('techcadd ERP')
  const { sans: reg, sansBold: bold, script } = await embedFaces(doc, ['sans', 'sansBold', 'script'])
  const mark = await doc.embedPng(await whiteLogo())
  const jpeg = o.photo && (await photoJpeg(o.photo))
  const logoW = (h: number) => (h * mark.width) / mark.height

  // ---- front ----
  const f = new Side(doc, doc.addPage([W * MM, H * MM]))
  f.band(0, 13.6)
  f.image(mark, (W - logoW(7.4)) / 2, 2.2, logoW(7.4), 7.4)
  f.text(CARD.tagline.join('  |  '), W / 2, 10.75, bold, 1.3, { color: WHITE, track: 0.45, align: 'center', opacity: 0.92 })

  let size = 3.6
  while (f.width('Student Membership Card', bold, size) > 52) size -= 0.05
  f.text('Student Membership Card', 4, 17.4, bold, size)
  f.text('STUDENT MEMBER', 4, 20.95, bold, 1.3, { color: BLUE, track: 0.5 })
  f.rect(4 + f.width('STUDENT MEMBER', bold, 1.3, 0.5) + 1.9, 20.85, 6, 0.2, BLUE, 0.6)

  const rows: [string, string, string][] = [
    [ICON.user, 'Student Name', v.name], [ICON.book, 'Course', v.course], [ICON.hash, 'Enrollment No.', v.regNo],
    [ICON.calendar, 'Date of Enrollment', cardDay(v.enrolledOn)], [ICON.badge, 'Valid Until', cardDay(v.validUntil)],
  ]
  rows.forEach(([icon, label, value], i) => {
    const cy = 22.9 + i * 5.1 + 1.8, max = 28.2
    f.circle(5.8, cy, 1.8, { color: BLUE })
    f.circle(5.8, cy, 1.33, { border: WHITE, line: 0.2, borderOpacity: 0.4 })
    f.icon(icon, 5.8, cy, 1.9)
    f.text(label, 9.1, cy, reg, 1.55, { color: GREY })
    f.text(':', 25.2, cy, reg, 1.75, { color: GREY })
    // a long name or course takes a second line
    const lines = i < 2 ? f.wrap(value, bold, 1.75, max) : [value]
    const shown = lines.length > 2 ? [lines[0], f.fit(lines.slice(1).join(' '), bold, 1.75, max)] : lines
    shown.forEach((l, n) => f.text(f.fit(l, bold, 1.75, max), 27.7, cy + (n - (shown.length - 1) / 2) * 2.1, bold, 1.75))
  })

  f.rect(PHOTO.x, PHOTO.y, PHOTO.w, PHOTO.h, hex('#eef0f8'))
  if (jpeg) f.image(await doc.embedJpg(jpeg), PHOTO.x, PHOTO.y, PHOTO.w, PHOTO.h)
  else f.icon(ICON.user, PHOTO.x + PHOTO.w / 2, PHOTO.y + PHOTO.h / 2, 10, hex('#b3b9d3'))
  const mid = PHOTO.x + PHOTO.w / 2
  f.text('Transform Your Career', mid, 39.9, script, 2.9, { color: BLUE, align: 'center' })
  const campus = `${v.campus} Campus`.toUpperCase()
  let cs = 1.4
  while (cs > 0.8 && f.width(campus, bold, cs, 0.15) > 19.8) cs -= 0.05
  const cw = f.width(campus, bold, cs, 0.15), pill = cw + 6.2
  f.round(mid - pill / 2, 42.9, pill, 2.75, 1.37, { color: BLUE })
  f.icon(ICON.pin, mid - pill / 2 + 2.75, 44.275, 1.5)
  f.text(campus, mid - pill / 2 + 4.2, 44.275, bold, cs, { color: WHITE, track: 0.15 })

  f.band(47.2, 6.8)
  const promises = CARD.promises.map((p) => f.wrap(p.toUpperCase(), bold, 1.15, 11, 0.15))
  const closing = f.wrap('Together, we build your future.', reg, 1.15, 13)
  const wide = (lines: string[], face: Face, track = 0) => Math.max(...lines.map((l) => f.width(l, face, 1.15, track)))
  const widths = [...promises.map((l) => 4.3 + wide(l, bold, 0.15)), wide(closing, reg)]
  const gap = (W - 6 - widths.reduce((a, b) => a + b, 0)) / (widths.length - 1)
  let x = 3
  promises.forEach((lines, i) => {
    f.circle(x + 1.6, 50.6, 1.5, { border: WHITE, line: 0.2, borderOpacity: 0.5 })
    f.icon(PROMISE_ICONS[i], x + 1.6, 50.6, 1.8)
    lines.forEach((l, n) => f.text(l, x + 4.3, 50.6 + (n - (lines.length - 1) / 2) * 1.4, bold, 1.15, { color: WHITE, track: 0.15 }))
    x += widths[i] + gap
  })
  closing.forEach((l, n) => f.text(l, W - 3, 50.6 + (n - (closing.length - 1) / 2) * 1.45, reg, 1.15, { color: WHITE, align: 'right', opacity: 0.85 }))

  // ---- back ----
  const b = new Side(doc, doc.addPage([W * MM, H * MM]))
  b.band(0, 10)
  b.image(mark, 4, 1.6, logoW(6.8), 6.8)
  b.text('STUDENT MEMBERSHIP CARD', W - 4.5, 3.6, bold, 1.1, { color: WHITE, track: 0.4, align: 'right', opacity: 0.75 })
  b.text(v.regNo, W - 4.5, 6.1, bold, 2.3, { color: WHITE, track: 0.5, align: 'right' })

  const LH = 1.95, room = W - 8 - 3 - 15
  b.rect(4, 12.4, 0.4, 1.8, BLUE)
  b.text('TERMS & CONDITIONS', 5.6, 13.3, bold, 1.5, { color: BLUE, track: 0.4 })
  let y = 15.4
  for (const t of CARD.terms) {
    b.circle(4.5, y + LH / 2, 0.3, { color: BLUE })
    for (const l of b.wrap(t, reg, 1.4, room - 1.8)) { b.text(l, 5.8, y + LH / 2, reg, 1.4, { color: BODY }); y += LH }
    y += 0.55
  }
  y += 0.6
  b.rect(4, y, 14, 0.2, BLUE, 0.55)
  y += 1.2
  b.text('CONTACT US', 4, y + 0.9, bold, 1.5, { color: BLUE, track: 0.4 })
  y += 2.5
  for (const t of [CARD.office, `Call : ${CARD.phone}`, `Website : ${CARD.website}`])
    for (const l of b.wrap(t, reg, 1.4, room)) { b.text(l, 4, y + LH / 2, reg, 1.4, { color: BODY }); y += LH }

  const qx = W - 4 - 15 + 0.6, qm = qx + 6.9
  ;[[o.verifyUrl, 'SCAN TO VERIFY', 12.6], [CARD.followUrl, 'FOLLOW US', 30.9]].forEach(([url, label, top]) => {
    const t = top as number
    b.round(qx + 0.15, t + 0.15, 13.5, 13.5, 1.3, { color: WHITE, border: BLUE, line: 0.3 })
    b.path(qrPath(url as string, qx + 1.1, t + 1.1, 11.6), DEEP)
    b.text(label as string, qm, t + 15.3, bold, 1.15, { color: NAVY, track: 0.3, align: 'center' })
  })

  b.band(49.8, 4.2)
  const cities = CARD.campuses.join('  |  ')
  const tw = b.width('CAMPUSES :', bold, 1.15, 0.4)
  const cx = (W - tw - 1.6 - b.width(cities, reg, 1.4)) / 2
  b.text('CAMPUSES :', cx, 51.9, bold, 1.15, { color: WHITE, track: 0.4, opacity: 0.8 })
  b.text(cities, cx + tw + 1.6, 51.9, reg, 1.4, { color: WHITE })
  return doc.save()
}
