import 'server-only'
// Bulk Upload files: the sample workbook (a "Data" sheet with the chosen columns, drop-down lists fed from a "Lists"
// sheet, and an "Instructions" sheet) and reading a filled-in .xlsx or .csv back. No extra libraries: the same
// hand-made zip as the downloads (lib/export/formats.ts), and Node's own inflate to read one.
import { inflateRawSync } from 'node:zlib'
import { colName, xml, zip } from '@/lib/export/formats'

export type SampleColumn = { label: string; required: boolean; list?: string; hint: string; example: string; width?: number }
export type SampleBook = { title: string; columns: SampleColumn[]; lists: Record<string, string[]>; notes: string[] }

const MAX_ROWS = 5000

/** The sample: row 1 the headers (required ones end in *), row 2 an example to overwrite or delete, drop-downs to row 5001. */
export function sampleXlsx(b: SampleBook): Buffer {
  const listNames = Object.keys(b.lists)
  const cellText = (ref: string, v: string, st = 0) => `<c r="${ref}" t="inlineStr"${st ? ` s="${st}"` : ''}><is><t xml:space="preserve">${xml(v)}</t></is></c>`
  // styles: 0 normal, 1 header (navy), 2 required header (red), 3 example (grey italic), 4 bold, 5 title
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="5"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><i/><sz val="11"/><color rgb="FF8B98AA"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="14"/><color rgb="FF10186A"/><name val="Calibri"/></font></fonts>
<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF10186A"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFB91C1C"/></patternFill></fill></fills>
<borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs>
<cellXfs count="6"><xf/><xf fontId="1" fillId="2" applyFont="1" applyFill="1"/><xf fontId="1" fillId="3" applyFont="1" applyFill="1"/><xf fontId="2" applyFont="1"/><xf fontId="3" applyFont="1"/><xf fontId="4" applyFont="1"/></cellXfs>
</styleSheet>`
  const validations = b.columns.map((c, i) => {
    if (!c.list || !b.lists[c.list]?.length) return ''
    const li = listNames.indexOf(c.list), col = colName(li)
    return `<dataValidation type="list" allowBlank="1" showErrorMessage="0" sqref="${colName(i)}2:${colName(i)}${MAX_ROWS + 1}"><formula1>Lists!$${col}$2:$${col}$${b.lists[c.list].length + 1}</formula1></dataValidation>`
  }).filter(Boolean)
  const data = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<sheetViews><sheetView workbookViewId="0" tabSelected="1"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
<cols>${b.columns.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width ?? Math.min(40, Math.max(14, c.label.length + 4, c.example.length + 2))}" customWidth="1"/>`).join('')}</cols>
<sheetData><row r="1">${b.columns.map((c, i) => cellText(`${colName(i)}1`, c.label + (c.required ? ' *' : ''), c.required ? 2 : 1)).join('')}</row>
<row r="2">${b.columns.map((c, i) => (c.example ? cellText(`${colName(i)}2`, `e.g. ${c.example}`, 3) : '')).join('')}</row></sheetData>
${validations.length ? `<dataValidations count="${validations.length}">${validations.join('')}</dataValidations>` : ''}
</worksheet>`
  const longest = Math.max(1, ...listNames.map((n) => b.lists[n].length))
  const lists = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<cols>${listNames.map((_, i) => `<col min="${i + 1}" max="${i + 1}" width="28" customWidth="1"/>`).join('')}</cols>
<sheetData>${Array.from({ length: longest + 1 }, (_, r) => `<row r="${r + 1}">${listNames.map((n, i) => (r === 0 ? cellText(`${colName(i)}1`, n, 1) : b.lists[n][r - 1] != null ? cellText(`${colName(i)}${r + 1}`, b.lists[n][r - 1]) : '')).join('')}</row>`).join('')}</sheetData>
</worksheet>`
  const help = [
    [b.title, '', '', ''],
    ...b.notes.map((n) => [n, '', '', '']),
    ['', '', '', ''],
    ['Column', 'Needed?', 'What to write', 'Example'],
    ...b.columns.map((c) => [c.label, c.required ? 'Required' : 'Optional', c.hint + (c.list ? ` (pick from the list: sheet “Lists”, column “${c.list}”)` : ''), c.example]),
  ]
  const head = 2 + b.notes.length + 1
  const instructions = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<cols><col min="1" max="1" width="30" customWidth="1"/><col min="2" max="2" width="11" customWidth="1"/><col min="3" max="3" width="90" customWidth="1"/><col min="4" max="4" width="24" customWidth="1"/></cols>
<sheetData>${help.map((row, r) => `<row r="${r + 1}">${row.map((v, i) => (v ? cellText(`${colName(i)}${r + 1}`, v, r === 0 ? 5 : r + 1 === head ? 1 : i === 1 && v === 'Required' ? 4 : 0) : '')).join('')}</row>`).join('')}</sheetData>
</worksheet>`
  return book([['Data', data], ['Lists', lists], ['Instructions', instructions]], styles)
}

/** The workbook zip: its sheets in order and the styles. */
function book(sheets: readonly (readonly [string, string])[], styles: string): Buffer {
  return zip([
    { name: '[Content_Types].xml', data: Buffer.from(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`) },
    { name: '_rels/.rels', data: Buffer.from(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`) },
    { name: 'xl/workbook.xml', data: Buffer.from(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map(([n], i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`) },
    { name: 'xl/_rels/workbook.xml.rels', data: Buffer.from(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`) },
    { name: 'xl/styles.xml', data: Buffer.from(styles) },
    ...sheets.map(([, x], i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: Buffer.from(x) })),
  ])
}

/** The same sample as CSV (headers and the example row only; no drop-downs). */
export function sampleCsv(b: SampleBook): Buffer {
  const q = (x: string) => (/[",\r\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x)
  const body = [b.columns.map((c) => q(c.label + (c.required ? ' *' : ''))).join(','), b.columns.map((c) => q(c.example ? `e.g. ${c.example}` : '')).join(',')].join('\r\n')
  return Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(body + '\r\n', 'utf8')])
}

// ---- reading -------------------------------------------------------------------------------------------------------

/** The files inside a zip (an .xlsx), by name. Only stored and deflated entries (all Excel writes). */
export function unzip(buf: Buffer): Map<string, Buffer> {
  let end = -1
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { end = i; break }
  if (end < 0) throw new Error('This is not an Excel (.xlsx) file')
  const count = buf.readUInt16LE(end + 10)
  let p = buf.readUInt32LE(end + 16)
  const out = new Map<string, Buffer>()
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('This Excel file is damaged')
    const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20), nameLen = buf.readUInt16LE(p + 28), extra = buf.readUInt16LE(p + 30), comment = buf.readUInt16LE(p + 32), local = buf.readUInt32LE(p + 42)
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString('utf8')
    const lstart = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28)
    const raw = buf.subarray(lstart, lstart + size)
    if (/\.(xml|rels)$/.test(name)) out.set(name, method === 8 ? inflateRawSync(raw) : Buffer.from(raw))
    p += 46 + nameLen + extra + comment
  }
  return out
}

const unxml = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&amp;/g, '&')
const textOf = (x: string) => [...x.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => unxml(m[1])).join('')
const colIndex = (ref: string) => { let n = 0; for (const ch of ref.replace(/\d+$/, '')) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1 }

/** The first sheet named "Data" (or the first sheet) as rows of text; numbers as written, Excel dates as day numbers. */
export function readXlsx(buf: Buffer): string[][] {
  const files = unzip(buf)
  const wb = files.get('xl/workbook.xml')?.toString('utf8')
  if (!wb) throw new Error('This is not an Excel (.xlsx) file')
  const sheets = [...wb.matchAll(/<sheet\b[^>]*name="([^"]*)"[^>]*r:id="([^"]+)"/g)].map((m) => ({ name: unxml(m[1]), rid: m[2] }))
  const pickSheet = sheets.find((s) => s.name.toLowerCase() === 'data') ?? sheets[0]
  const rels = files.get('xl/_rels/workbook.xml.rels')?.toString('utf8') ?? ''
  const target = [...rels.matchAll(/<Relationship\b[^>]*>/g)].map((m) => m[0]).find((r) => r.includes(`Id="${pickSheet?.rid}"`))?.match(/Target="([^"]+)"/)?.[1]
  const path = target ? (target.startsWith('/') ? target.slice(1) : `xl/${target}`) : 'xl/worksheets/sheet1.xml'
  const sheet = files.get(path)?.toString('utf8')
  if (!sheet) throw new Error('The sheet could not be read')
  const shared = [...(files.get('xl/sharedStrings.xml')?.toString('utf8') ?? '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textOf(m[1]))
  const rows: string[][] = []
  for (const rm of sheet.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const r = Number(rm[0].match(/\br="(\d+)"/)?.[1] ?? rows.length + 1) - 1
    const cells: string[] = []
    for (const cm of (rm[1] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[1], body = cm[2] ?? ''
      const ref = attrs.match(/\br="([A-Z]+\d+)"/)?.[1]
      const t = attrs.match(/\bt="([^"]+)"/)?.[1]
      const v = body.match(/<v>([\s\S]*?)<\/v>/)?.[1]
      const value = t === 's' ? shared[Number(v)] ?? '' : t === 'inlineStr' ? textOf(body) : v != null ? unxml(v) : ''
      cells[ref ? colIndex(ref) : cells.length] = value
    }
    rows[r] = Array.from(cells, (c) => c ?? '')
    if (rows.length > MAX_ROWS + 5) throw new Error(`At most ${MAX_ROWS} rows in one upload: split the file`)
  }
  return Array.from(rows, (r) => r ?? [])
}

/** RFC 4180 CSV (quoted fields, "" escapes, CRLF/LF, a BOM). */
export function readCsv(text: string): string[][] {
  const out: string[][] = []
  let row: string[] = [], field = '', q = false
  const s = text.replace(/^﻿/, '')
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (q) { if (c === '"' && s[i + 1] === '"') { field += '"'; i++ } else if (c === '"') q = false; else field += c }
    else if (c === '"') q = true
    else if (c === ',') { row.push(field); field = '' }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(field); field = ''; out.push(row); row = [] }
    else field += c
  }
  row.push(field); out.push(row)
  if (out.length > MAX_ROWS + 5) throw new Error(`At most ${MAX_ROWS} rows in one upload: split the file`)
  return out
}

/** A file's rows: .xlsx by its zip signature, anything else read as CSV text. */
export function readSheet(buf: Buffer): string[][] {
  return buf.subarray(0, 2).toString('latin1') === 'PK' ? readXlsx(buf) : readCsv(buf.toString('utf8'))
}
export const MAX_UPLOAD_ROWS = MAX_ROWS
