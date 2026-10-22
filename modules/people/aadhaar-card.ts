// Checks an uploaded Aadhaar card: its QR code is read and compared with the student on record. The QR is what the
// card itself carries in machine form (the printed text is not read): the "secure QR" of cards since 2018 (a long
// number: compressed fields — reference id starting with the last 4 Aadhaar digits, name, date of birth, gender...)
// or the older XML QR (uid, name, gender, dob / yob). A photo or screenshot of the card is needed: an e-Aadhaar PDF is
// locked with a password, and a WebP picture cannot be decoded here.
import { gunzipSync, inflateSync } from 'zlib'
import jpeg from 'jpeg-js'
import jsQR from 'jsqr'
import { PNG } from 'pngjs'

export type AadhaarCard = { kind: 'secure' | 'xml'; name: string; dob: string | null; yob: string | null; gender: string | null; last4: string | null }
export type CardCheck = {
  /** verified: the card was read and agrees with the student; mismatch: read, but the name / birth date / number differ; unreadable: no Aadhaar QR found */
  status: 'verified' | 'mismatch' | 'unreadable'
  /** the name as the card has it (null when unreadable) */
  cardName: string | null
  /** what is wrong, in plain words (empty when verified) */
  problems: string[]
}
export type CardPerson = { firstName: string; lastName?: string | null; dob?: string | null; aadhaarLast4?: string | null }

// ---- reading the QR ----

type Rgba = { data: Uint8ClampedArray; width: number; height: number }

function decodeImage(bytes: Buffer, mime: string): Rgba | null {
  try {
    if (mime === 'image/jpeg') {
      const img = jpeg.decode(bytes, { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: 768, maxResolutionInMP: 60 })
      return { data: new Uint8ClampedArray(img.data.buffer, img.data.byteOffset, img.data.length), width: img.width, height: img.height }
    }
    if (mime === 'image/png') {
      const img = PNG.sync.read(bytes)
      return { data: new Uint8ClampedArray(img.data.buffer, img.data.byteOffset, img.data.length), width: img.width, height: img.height }
    }
  } catch { /* a broken picture: no QR */ }
  return null
}

/** The picture made `f` times smaller (each new pixel the average of an f×f block). */
function shrink(img: Rgba, f: number): Rgba {
  const w = Math.floor(img.width / f), h = Math.floor(img.height / f), out = new Uint8ClampedArray(w * h * 4), n = f * f
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, b = 0
    for (let dy = 0; dy < f; dy++) for (let dx = 0; dx < f; dx++) { const i = ((y * f + dy) * img.width + x * f + dx) * 4; r += img.data[i]; g += img.data[i + 1]; b += img.data[i + 2] }
    const o = (y * w + x) * 4; out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; out[o + 3] = 255
  }
  return { data: out, width: w, height: h }
}

/** The text of the first QR code found in the picture, trying it at a few sizes (a dense QR needs the full size, a blurred one a smaller one). */
export function readQr(bytes: Buffer, mime: string): string | null {
  const img = decodeImage(bytes, mime)
  if (!img) return null
  const tries: Rgba[] = []
  const mp = img.width * img.height / 1e6
  if (mp <= 20) tries.push(img)
  for (const f of [2, 3, 4]) if (img.width / f >= 500 && img.height / f >= 300) tries.push(shrink(img, f))
  for (const t of tries) {
    const hit = jsQR(t.data, t.width, t.height, { inversionAttempts: 'attemptBoth' })
    if (hit?.data) return hit.data
  }
  return null
}

// ---- what the QR says ----

const field = (b: Buffer) => b.toString('latin1').trim()

/** The card's details from the QR text; null when it is not an Aadhaar QR. */
export function parseAadhaarQr(text: string): AadhaarCard | null {
  const t = text.trim()
  // the older QR: <PrintLetterBarcodeData uid="..." name="..." gender="M" yob="1990" dob="01/02/1990" .../>
  if (/<PrintLetterBarcodeData\b/i.test(t) || /<QPDB\b/i.test(t)) {
    const attr = (k: string) => t.match(new RegExp(`\\b${k}="([^"]*)"`, 'i'))?.[1]?.trim() || null
    const name = attr('name') ?? attr('n')
    if (!name) return null
    const uid = (attr('uid') ?? attr('u') ?? '').replace(/\D/g, '')
    return { kind: 'xml', name, dob: isoDay(attr('dob') ?? attr('d')), yob: attr('yob') ?? attr('dob')?.match(/\d{4}/)?.[0] ?? null, gender: attr('gender') ?? attr('g'), last4: uid.length >= 4 ? uid.slice(-4) : null }
  }
  // the secure QR: a long decimal number -> bytes -> gzip -> fields separated by 0xFF, the signature at the end
  if (!/^\d{200,}$/.test(t)) return null
  let raw: Buffer
  try {
    let hex = BigInt(t).toString(16)
    if (hex.length % 2) hex = '0' + hex
    const packed = Buffer.from(hex, 'hex')
    try { raw = gunzipSync(packed) } catch { raw = inflateSync(packed) }
  } catch { return null }
  const parts: Buffer[] = []
  let from = 0
  for (let i = 0; i < raw.length && parts.length < 20; i++) if (raw[i] === 0xff) { parts.push(raw.subarray(from, i)); from = i + 1 }
  const v = field(parts[0] ?? Buffer.alloc(0)).startsWith('V') ? 1 : 0 // "V2", "V3"... come first on newer cards
  const at = (i: number) => (parts[i + v] ? field(parts[i + v]) : '')
  const ref = at(1), name = at(2), dob = at(3), gender = at(4)
  if (!name || !/^\d{4}/.test(ref)) return null
  return { kind: 'secure', name, dob: isoDay(dob), yob: dob.match(/\d{4}/)?.[0] ?? null, gender: gender || null, last4: ref.slice(0, 4) }
}

/** '01-02-1990' / '01/02/1990' / '1990-02-01' -> '1990-02-01'; null for anything else (e.g. a year alone). */
function isoDay(s: string | null | undefined): string | null {
  if (!s) return null
  let m = s.match(/^(\d{2})[-/.](\d{2})[-/.](\d{4})$/)
  if (m) return `${m[3]}-${m[2]}-${m[1]}`
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  return m ? s : null
}

// ---- comparing with the student ----

const TITLES = new Set(['MR', 'MRS', 'MS', 'MISS', 'SHRI', 'SMT', 'SH', 'KU', 'KUMARI', 'DR', 'MASTER', 'BABY'])
const words = (s: string) => s.toUpperCase().replace(/[^A-Z\s]/g, ' ').split(/\s+/).filter((w) => w && !TITLES.has(w))

function edits(a: string, b: string): number {
  const d = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0]; d[0] = i
    for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t }
  }
  return d[b.length]
}
/** One word of a name against another: the same, an initial of it, or one / two letters off in a long word (Gurpreet / Gurprit). */
function sameWord(a: string, b: string) {
  if (a === b) return true
  if (a.length === 1 || b.length === 1) return a[0] === b[0]
  if (Math.min(a.length, b.length) < 4) return false
  return edits(a, b) <= (Math.max(a.length, b.length) >= 7 ? 2 : 1)
}

/**
 * Whether the name typed for the student is the name on the card: every word of one is in the other (in any order),
 * so a middle name on the card, an initial ("R. K. Sharma") or a small spelling difference still matches; a
 * different first name or surname does not.
 */
export function sameName(typed: string, onCard: string): boolean {
  const t = words(typed), c = words(onCard)
  if (!t.length || !c.length) return false
  if (t.join('') === c.join('')) return true // "Gurpreet Kaur" / "GURPREETKAUR"
  const within = (xs: string[], ys: string[]) => xs.every((x) => ys.some((y) => sameWord(x, y)))
  return within(t, c) || within(c, t)
}

const day = (iso: string) => { const [y, m, d] = iso.split('-'); return `${d}-${m}-${y}` }

/** The card against the student on record; problems in plain words. */
export function compareCard(card: AadhaarCard, p: CardPerson): string[] {
  const problems: string[] = []
  const typed = [p.firstName, p.lastName].filter(Boolean).join(' ')
  if (!sameName(typed, card.name)) problems.push(`The name on the Aadhaar card is “${card.name}”, but the student is “${typed}”.`)
  if (p.dob) {
    if (card.dob && card.dob !== p.dob) problems.push(`The date of birth on the card is ${day(card.dob)}, but the student’s is ${day(p.dob)}.`)
    else if (!card.dob && card.yob && card.yob !== p.dob.slice(0, 4)) problems.push(`The card gives the year of birth as ${card.yob}, but the student was born in ${p.dob.slice(0, 4)}.`)
  }
  if (p.aadhaarLast4 && card.last4 && p.aadhaarLast4 !== card.last4) problems.push(`The Aadhaar number on the card ends in ${card.last4}, but the number on record ends in ${p.aadhaarLast4}.`)
  return problems
}

/** Reads the card in the file and compares it with the student. */
export function checkAadhaarCard(bytes: Buffer, mime: string, p: CardPerson): CardCheck {
  const unreadable = (why: string): CardCheck => ({ status: 'unreadable', cardName: null, problems: [why] })
  if (mime === 'application/pdf') return unreadable('An Aadhaar PDF (e-Aadhaar) is locked with a password, so it cannot be checked. Upload a photo or screenshot of the card instead, with its QR code.')
  if (mime === 'image/webp') return unreadable('This picture type (WebP) cannot be checked. Upload the card as a JPG or PNG photo or screenshot.')
  const text = readQr(bytes, mime)
  if (!text) return unreadable('The QR code on the Aadhaar card could not be read. Upload a clear, straight photo of the card with the whole QR code sharp and well lit (not cut off, no glare).')
  const card = parseAadhaarQr(text)
  if (!card) return unreadable('The QR code in this picture is not an Aadhaar QR code. Upload a photo of the Aadhaar card itself.')
  const problems = compareCard(card, p)
  return { status: problems.length ? 'mismatch' : 'verified', cardName: card.name, problems }
}
