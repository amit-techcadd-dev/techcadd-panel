import 'server-only'
// Reading a syllabus someone already has (PDF, Word .docx, Excel .xlsx / .csv or plain text) into the syllabus sheet:
// modules and their topics, in order. Nothing is saved here: the editor fills its rows and the person checks them
// before saving. Pictures (and scanned PDFs) have no text to read.
import { toCsv, toXlsx, type Sheet } from '@/lib/export/formats'
import { readCsv, readXlsx, unzip } from '@/lib/import/workbook'

export type ReadTopic = { module: string | null; title: string }
export const MAX_TOPICS = 300

// "Module 1", "Unit II: Basics", "Week-3", "Chapter: Drawing": the word, then a number or a separator
const MODULE_WORD = /^(module|unit|chapter|section|part|week|day|level|phase|lesson|session|semester|term|month|stage|block)\s*(#?\s*([0-9]+|[ivxlc]+\b|[a-z]\b|one|two|three|four|five|six|seven|eight|nine|ten)\b|[-–—:])/i
const BULLET = /^[\s•‣⁃∙▪▫●○◦■□➢➤✓✔❖►▶\-*–—•·>»o]+\s+/
const NUMBER = /^\(?(\d{1,3}(\.\d{1,3})*|[a-z]|[ivx]{1,5})[.):\]]\s*(?=\S)/i
const NOISE = /^(page\s*\d+(\s*(of|\/)\s*\d+)?|\d+|s\.?\s*no\.?|sr\.?\s*no\.?|contents?|table of contents|syllabus|topics?|modules?|course (outline|content|syllabus|curriculum)|curriculum|index)$/i

const clean = (s: string) => s.replace(/[ \t​]+/g, ' ').replace(/\s+/g, ' ').trim()
const cap = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s)
const stripMarks = (s: string) => clean(s.replace(BULLET, '').replace(NUMBER, '').replace(/^[-–—:.\s]+/, ''))

/** Is this line a module / unit heading rather than a topic? */
function isHeading(line: string, bulleted: boolean) {
  if (bulleted) return false
  if (MODULE_WORD.test(line) && line.length <= 120) return true
  if (/:$/.test(line) && line.length <= 80 && !/[.,;]\s/.test(line)) return true
  const letters = line.replace(/[^a-z]/gi, '')
  return letters.length >= 4 && line.length <= 60 && letters === letters.toUpperCase() && /[A-Z]/.test(letters) && line.split(' ').length <= 8
}

/** Lines of text (with an optional "this is a heading" hint from Word styles) → modules and topics. */
export function topicsFromLines(lines: { text: string; heading?: boolean; listItem?: boolean }[]): ReadTopic[] {
  const out: ReadTopic[] = []
  let module: string | null = null
  for (const l of lines) {
    const raw = clean(l.text)
    if (!raw || NOISE.test(raw)) continue
    const bulleted = !!l.listItem || BULLET.test(raw)
    const heading = l.heading ?? isHeading(raw, bulleted)
    const text = stripMarks(raw)
    if (text.length < 2 || NOISE.test(text)) continue
    if (heading) { module = cap(raw.replace(/:$/, '').trim(), 120); continue }
    // "Topics: A, B, C" or a long line of comma-separated items: one topic each
    const parts = text.length > 120 && text.includes(',') ? text.split(/\s*[,;]\s*/) : [text]
    for (const p of parts) if (p.length >= 2) out.push({ module, title: cap(p, 200) })
    if (out.length >= MAX_TOPICS) break
  }
  // one line before the first module (the course's name at the top) is a title, not a topic
  if (out.length > 1 && !out[0].module && out.slice(1).every((t) => t.module)) out.shift()
  return out.slice(0, MAX_TOPICS)
}

/** A table (spreadsheet rows, or a Word table): a header row names the module / topic columns, if there is one. */
export function topicsFromTable(rows: string[][]): ReadTopic[] {
  const cells = rows.map((r) => r.map((c) => clean(c ?? ''))).filter((r) => r.some(Boolean))
  if (!cells.length) return []
  const isTopicHead = (c: string) => /^(topics?|sub[- ]?topics?|titles?|contents?|lessons?|subjects?|description|details|syllabus|chapter name|topic name|particulars)\b/i.test(c)
  const isModuleHead = (c: string) => /^(modules?|units?|chapters?|sections?|weeks?|days?|parts?|levels?|phases?|sessions?|months?|module name|unit name)\b/i.test(c)
  const h = cells.slice(0, 10).findIndex((r) => r.filter(Boolean).length >= 2 && (r.some(isTopicHead) || r.some(isModuleHead)))
  let topicCol: number, moduleCol: number, body: string[][]
  if (h >= 0) {
    const head = cells[h]
    const mods = head.map((c, i) => (isModuleHead(c) ? i : -1)).filter((i) => i >= 0)
    const tops = head.map((c, i) => (isTopicHead(c) && !mods.includes(i) ? i : -1)).filter((i) => i >= 0)
    moduleCol = mods[0] ?? -1
    topicCol = tops[0] ?? head.findIndex((c, i) => i !== moduleCol && c && !/^(s\.?\s*no|sr|#|no\.?|hours?|duration|days?)\b/i.test(c))
    body = cells.slice(h + 1)
  } else {
    // no header: leave out serial-number / hours columns, then module + topic, or one column of lines
    const width = Math.max(...cells.map((r) => r.length))
    const useful = Array.from({ length: width }, (_, i) => i).filter((i) => {
      const vals = cells.map((r) => r[i] ?? '').filter(Boolean)
      return vals.length > 0 && !vals.every((v) => /^[\d.\s:hrsmin-]+$/i.test(v))
    })
    if (useful.length < 2) return topicsFromLines(cells.map((r) => ({ text: useful.length ? r[useful[0]] ?? '' : r.join(' ') })))
    moduleCol = useful[0]; topicCol = useful[1]; body = cells
  }
  if (topicCol < 0) return []
  const out: ReadTopic[] = []
  let module: string | null = null
  for (const r of body) {
    const m = moduleCol >= 0 ? r[moduleCol] ?? '' : ''
    if (m) module = cap(m.replace(/:$/, ''), 120) // a merged / blank module cell keeps the one above
    const t = r[topicCol] ?? ''
    if (!t) continue
    // one cell holding several topics (lines or bullets): each its own topic
    const parts = t.split(/\s*(?:\r?\n|•|;)\s*/).map(stripMarks).filter((p) => p.length >= 2 && !NOISE.test(p))
    for (const p of parts) out.push({ module, title: cap(p, 200) })
    if (out.length >= MAX_TOPICS) break
  }
  return out.slice(0, MAX_TOPICS)
}

const unxml = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&#x([0-9a-f]+);/gi, (_, x) => String.fromCodePoint(parseInt(x, 16))).replace(/&amp;/g, '&')
const runText = (p: string) => unxml([...p.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:(tab|br)\b[^>]*\/>/g)].map((m) => (m[1] != null ? m[1] : ' ')).join(''))

/** A Word .docx: its tables (if one is a topic table) or else its paragraphs, Heading styles marking modules. */
function readDocx(buf: Buffer): ReadTopic[] {
  const doc = unzip(buf).get('word/document.xml')?.toString('utf8')
  if (!doc) throw new Error('This Word file could not be read: save it as .docx or PDF')
  const tables = [...doc.matchAll(/<w:tbl>([\s\S]*?)<\/w:tbl>/g)].map((t) =>
    [...t[1].matchAll(/<w:tr\b[\s\S]*?<\/w:tr>/g)].map((tr) => [...tr[0].matchAll(/<w:tc\b[\s\S]*?<\/w:tc>/g)].map((tc) =>
      [...tc[0].matchAll(/<w:p\b[\s\S]*?<\/w:p>/g)].map((p) => runText(p[0])).filter((x) => x.trim()).join('\n'))))
  const fromTables = tables.flatMap((t) => topicsFromTable(t))
  const paras = [...doc.replace(/<w:tbl>[\s\S]*?<\/w:tbl>/g, '').matchAll(/<w:p\b[\s\S]*?<\/w:p>/g)].map((m) => {
    const style = m[0].match(/<w:pStyle w:val="([^"]+)"/)?.[1] ?? ''
    return { text: runText(m[0]), heading: /^(heading|title|berschrift|titre)\s*[1-3]?$/i.test(style) || /^Heading[1-3]$/i.test(style) ? true : undefined, listItem: /<w:numPr>/.test(m[0]) || /list/i.test(style) }
  })
  const fromParas = topicsFromLines(paras)
  return fromTables.length >= fromParas.length ? fromTables : fromParas
}

/** A PDF's text, page by page (scanned PDFs have none). */
async function readPdf(buf: Buffer): Promise<ReadTopic[]> {
  const { extractText, getDocumentProxy } = await import('unpdf')
  const pdf = await getDocumentProxy(new Uint8Array(buf))
  const { text } = await extractText(pdf, { mergePages: false })
  return topicsFromLines((text as string[]).flatMap((page) => page.split(/\r?\n/)).map((t) => ({ text: t })))
}

/** The modules and topics in an uploaded syllabus file. Throws a plain message when the file has none to read. */
export async function readSyllabusTopics(fileName: string, bytes: Buffer): Promise<ReadTopic[]> {
  const name = fileName.toLowerCase()
  const head = bytes.subarray(0, 8)
  let topics: ReadTopic[]
  if (head.subarray(0, 5).toString('latin1') === '%PDF-') topics = await readPdf(bytes)
  else if (head.subarray(0, 2).toString('latin1') === 'PK') {
    const files = unzip(bytes)
    if (files.has('word/document.xml')) topics = readDocx(bytes)
    else if (files.has('xl/workbook.xml')) topics = topicsFromTable(readXlsx(bytes))
    else throw new Error('Upload the syllabus as PDF, Word (.docx), Excel (.xlsx / .csv) or a text file')
  } else if (head.readUInt32BE(0) === 0xd0cf11e0) throw new Error('Old Word / Excel files (.doc / .xls) cannot be read: save it as .docx, .xlsx or PDF')
  else if (/^\x89PNG|^\xff\xd8|^GIF8|^RIFF/.test(head.toString('latin1'))) throw new Error('A picture has no text to read: the topics are not filled in. Type them, or upload the syllabus as PDF, Word or Excel')
  else {
    const text = bytes.toString('utf8')
    if (/\u0000/.test(text.slice(0, 2000))) throw new Error('Upload the syllabus as PDF, Word (.docx), Excel (.xlsx / .csv) or a text file')
    topics = name.endsWith('.csv') ? topicsFromTable(readCsv(text)) : topicsFromLines(text.split(/\r?\n/).map((t) => ({ text: t })))
  }
  if (!topics.length) throw new Error('No topics could be read from this file (a scanned PDF has no text). Type the topics, or upload a PDF, Word or Excel file with text')
  return topics
}

/** The sample sheet for "Fill from a file": a Module and a Topic column, one topic per row (a blank module keeps the one above). */
export const SYLLABUS_SAMPLE: Sheet = {
  title: 'Syllabus: one topic per row. Module can be left blank under the first topic of a module. Replace these rows with your course.',
  columns: [{ label: 'Module', width: 34 }, { label: 'Topic', width: 60 }],
  rows: [
    ['Module 1: Introduction', 'Interface, workspace and settings'],
    ['', 'Drawing units and limits'],
    ['', 'Opening, saving and templates'],
    ['Module 2: Drawing tools', 'Lines, polylines and rectangles'],
    ['', 'Circles, arcs and ellipses'],
    ['', 'Object snaps and tracking'],
    ['Module 3: Editing', 'Move, copy, rotate and scale'],
    ['', 'Trim, extend, fillet and chamfer'],
    ['', 'Arrays and mirror'],
    ['Module 4: Project', 'Final project drawing'],
  ],
}
export const syllabusSampleXlsx = () => toXlsx(SYLLABUS_SAMPLE)
export const syllabusSampleCsv = () => toCsv(SYLLABUS_SAMPLE)
