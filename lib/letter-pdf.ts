import 'server-only'
// An internship letter as a real PDF (download), laid out like the printable page (components/letter-body.tsx and the
// .lt-* rules in app/globals.css): A4, the company's letterhead behind every page, the text between 34 mm and 263 mm
// from the top and 22 mm / 16 mm from the sides, the reference and date on top, the stamp under "Regards,", and
// "Page n of N" when it runs over one page. Text in Noto Sans (Latin, ₹, Punjabi, Hindi).
import { PDFDocument, rgb, type PDFImage, type PDFPage, type RGB } from 'pdf-lib'
import { embedFaces, type Face } from '@/lib/pdf-fonts'
import { toBlocks, type Inline } from '@/lib/letters/render'

const MM = 72 / 25.4
const W = 210 * MM, H = 297 * MM
const LEFT = 22 * MM, RIGHT = 16 * MM, TOP = 34 * MM, ROOM = 229 * MM
const BOX_W = W - LEFT - RIGHT
const INK = rgb(0.12, 0.14, 0.19), NAVY = rgb(0.12, 0.16, 0.42), GREY = rgb(0.29, 0.32, 0.39), PALE = rgb(0.55, 0.58, 0.65)
const CLOSING = /^(regards|warm regards|best regards|yours (sincerely|faithfully|truly)|sincerely),?$/i

/** A picture given as a data: URL or a file under public/ (PNG or JPG; anything else: null). */
async function imageBytes(src: string | null): Promise<{ bytes: Uint8Array; png: boolean } | null> {
  if (!src) return null
  const m = /^data:image\/(png|jpe?g);base64,(.+)$/i.exec(src)
  if (m) return { bytes: new Uint8Array(Buffer.from(m[2], 'base64')), png: m[1].toLowerCase() === 'png' }
  if (src.startsWith('/') && /\.(png|jpe?g)$/i.test(src) && !src.includes('..')) {
    const { readFile } = await import('fs/promises')
    const { join } = await import('path')
    const bytes = await readFile(join(process.cwd(), 'public', src.slice(1))).catch(() => null)
    return bytes ? { bytes: new Uint8Array(bytes), png: /\.png$/i.test(src) } : null
  }
  return null
}

/** The plain letterhead (a company without an uploaded one), drawn: its SVG cannot go into a PDF as a picture. */
function plainHead(page: PDFPage, f: { bold: Face; sans: Face }, c: { name: string; legalName?: string | null; contact?: string }) {
  const navy = rgb(0.04, 0.11, 0.42)
  page.drawRectangle({ x: 0, y: 0, width: 5 * MM, height: H, color: navy })
  f.bold.draw(page, c.name, { x: 22 * MM, y: H - 19 * MM, size: 10 * MM, color: navy })
  if (c.legalName && c.legalName !== c.name) f.sans.draw(page, c.legalName, { x: 22 * MM, y: H - 25.5 * MM, size: 3.4 * MM, color: GREY })
  page.drawRectangle({ x: 22 * MM, y: H - 29 * MM, width: 172 * MM, height: 0.5 * MM, color: navy })
  page.drawRectangle({ x: 22 * MM, y: H - 268.3 * MM, width: 172 * MM, height: 0.3 * MM, color: rgb(0.6, 0.64, 0.75) })
  if (c.contact) f.sans.draw(page, c.contact, { x: 22 * MM, y: H - 274 * MM, size: 3.2 * MM, color: GREY })
  page.drawRectangle({ x: 0, y: 0, width: W, height: 8 * MM, color: navy })
}

/** A word, in pieces when part of it is bold ("**Ira**," is one word: "Ira" bold and "," plain). */
type Word = { text: string; bold: boolean }[]
function words(parts: Inline[]): Word[] {
  const out: Word[] = []
  let glue = false // the last word may continue (no space after it yet)
  for (const p of parts) {
    const bits = p.text.split(/(\s+)/)
    bits.forEach((t) => {
      if (!t) return
      if (/^\s+$/.test(t)) { glue = false; return }
      if (glue && out.length) out[out.length - 1].push({ text: t, bold: !!p.bold })
      else out.push([{ text: t, bold: !!p.bold }])
      glue = true
    })
  }
  return out
}

export type LetterPdfInput = {
  text: string; refNo: string; date: string; draft?: boolean; cancelled?: boolean
  letterhead: string; sign: string | null
  company: { name: string; legalName?: string | null; contact?: string }
  title: string
}

export async function letterPdf(l: LetterPdfInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.setTitle(l.title); doc.setAuthor(l.company.name); doc.setCreator('techcadd ERP')
  const { sans, sansBold } = await embedFaces(doc, ['sans', 'sansBold'])
  const head = await imageBytes(l.letterhead)
  const headImg: PDFImage | null = head ? await (head.png ? doc.embedPng(head.bytes) : doc.embedJpg(head.bytes)).catch(() => null) : null
  const signRaw = await imageBytes(l.sign)
  const signImg: PDFImage | null = signRaw ? await (signRaw.png ? doc.embedPng(signRaw.bytes) : doc.embedJpg(signRaw.bytes)).catch(() => null) : null

  const pages: PDFPage[] = []
  let page!: PDFPage
  let y = 0 // the top of the next line, in points from the bottom
  const bottom = H - TOP - ROOM
  const newPage = () => {
    page = doc.addPage([W, H])
    if (headImg) page.drawImage(headImg, { x: 0, y: 0, width: W, height: H })
    else plainHead(page, { bold: sansBold, sans }, l.company)
    pages.push(page)
    y = H - TOP
  }
  newPage()
  /** room for `h` more points on this page, else a new page */
  const need = (h: number) => { if (y - h < bottom && y < H - TOP) newPage() }

  // the reference and the date
  const ref = `Ref. ${l.refNo}`, date = `Date: ${l.date}`
  sans.draw(page, ref, { x: LEFT, y: y - 9, size: 9, color: GREY })
  sans.draw(page, date, { x: W - RIGHT - sans.widthOfTextAtSize(date, 9), y: y - 9, size: 9, color: GREY })
  y -= 9 * 1.45 + 6 * MM

  /** Draws words wrapped to `width` from `x`; justify all lines but the last. Returns nothing; moves y. */
  const flow = (ws: Word[], o: { x: number; width: number; size: number; lead: number; color: RGB; align?: 'left' | 'center' | 'justify'; boldAll?: boolean; marker?: string }) => {
    const face = (bold: boolean) => (bold || o.boldAll ? sansBold : sans)
    const wide = (w: Word) => w.reduce((a, g) => a + face(g.bold).widthOfTextAtSize(g.text, o.size), 0)
    const space = sans.widthOfTextAtSize(' ', o.size)
    const lines: Word[][] = []
    let cur: Word[] = [], width = 0
    for (const w of ws) {
      const ww = wide(w)
      if (cur.length && width + space + ww > o.width) { lines.push(cur); cur = []; width = 0 }
      width += (cur.length ? space : 0) + ww
      cur.push(w)
    }
    if (cur.length) lines.push(cur)
    lines.forEach((line, n) => {
      need(o.lead)
      const base = y - o.size
      if (n === 0 && o.marker) sans.draw(page, o.marker, { x: o.x - 5 * MM, y: base, size: o.size, color: o.color })
      const natural = line.reduce((a, w) => a + wide(w), 0)
      const gaps = line.length - 1
      const last = n === lines.length - 1
      const gap = o.align === 'justify' && !last && gaps > 0 ? (o.width - natural) / gaps : space
      let x = o.align === 'center' ? o.x + (o.width - (natural + gaps * space)) / 2 : o.x
      for (const w of line) {
        for (const g of w) { face(g.bold).draw(page, g.text, { x, y: base, size: o.size, color: o.color }); x += face(g.bold).widthOfTextAtSize(g.text, o.size) }
        x += gap
      }
      y -= o.lead
    })
  }

  const blocks = toBlocks(l.text)
  blocks.forEach((b, bi) => {
    const next = blocks[bi + 1]
    if (b.type === 'h1') {
      need(15 * 1.45 + 30)
      flow(words(b.lines[0]), { x: LEFT, width: BOX_W, size: 15, lead: 15 * 1.45, color: NAVY, align: 'center', boldAll: true })
      y -= 6 * MM - 4
    } else if (b.type === 'h2') {
      y -= 4.5 * MM
      need(12 * 1.45 + 30) // a heading never sits alone at the foot of a page
      flow(words(b.lines[0]), { x: LEFT, width: BOX_W, size: 12, lead: 12 * 1.45, color: NAVY, boldAll: true })
      y -= 1.6 * MM
    } else if (b.type === 'p') {
      const plain = b.lines.map((ln) => ln.map((x) => x.text).join('')).join(' ').trim()
      const closing = CLOSING.test(plain) && signImg
      // the sign-off, the stamp and the name after it stay on one page
      if (closing) need(11 * 1.45 * 3 + 30 * MM)
      b.lines.forEach((ln) => flow(words(ln), { x: LEFT, width: BOX_W, size: 11, lead: 11 * 1.45, color: INK, align: 'justify' }))
      y -= 2.8 * MM
      if (closing && signImg) {
        const w = 38 * MM, h = (signImg.height / signImg.width) * w
        need(h)
        page.drawImage(signImg, { x: LEFT - 1 * MM, y: y - h + 1.5 * MM, width: w, height: h })
        y -= h - 1.5 * MM + 1 * MM
      }
    } else {
      b.items.forEach((it, j) => flow(words(it), { x: LEFT + 7 * MM, width: BOX_W - 7 * MM, size: 11, lead: 11 * 1.45, color: INK, marker: b.type === 'ol' ? `${j + 1}.` : '•' }))
      y -= 1.4 * MM
      if (next && next.type !== 'ol' && next.type !== 'ul') y -= 2.2 * MM
    }
  })

  if (pages.length > 1) pages.forEach((p, n) => {
    const s = `Page ${n + 1} of ${pages.length}`
    sans.draw(p, s, { x: W - RIGHT - sans.widthOfTextAtSize(s, 8), y: 30.5 * MM, size: 8, color: PALE })
  })
  if (l.draft || l.cancelled) {
    const s = l.cancelled ? 'CANCELLED' : 'DRAFT - NOT ISSUED'
    sansBold.draw(pages[0], s, { x: W / 2 - sansBold.widthOfTextAtSize(s, 30) / 2 * Math.cos(Math.PI / 7.5), y: H * 0.55, size: 30, color: rgb(0.86, 0.15, 0.15), opacity: 0.2, rotate: -24 })
  }
  return doc.save()
}
