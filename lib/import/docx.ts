import 'server-only'
// Reads a Word file (.docx) into plain blocks: headings, paragraphs and tables (rows of cell text). Used for a B2B
// partner's fee sheet, so the partner portal shows the fees as tables without Word. No extra libraries: the same unzip
// as the Bulk Upload sheets, and the document's own XML. Pictures, colours and fonts are left out.
import { unzip } from '@/lib/import/workbook'

export type DocBlock = { t: 'h'; text: string } | { t: 'p'; text: string } | { t: 'table'; rows: string[][] }

const unxml = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&amp;/g, '&')

/** The text of a run of XML: <w:t> pieces, tabs and line breaks. */
const textOf = (x: string) => x
  .replace(/<w:tab\/>/g, '\t').replace(/<w:(?:br|cr)\b[^>]*\/>/g, '\n')
  .replace(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:t\s*\/>|(\t|\n)|<[^>]+>/g, (_, t, ws) => (t != null ? unxml(t) : ws ?? ''))
  .replace(/[ \u00a0]+/g, ' ').trim()

/** The top-level elements of a piece of XML with the given tag (nested ones of the same tag stay inside their parent). */
function children(xml: string, tags: string[]): { tag: string; body: string }[] {
  const out: { tag: string; body: string }[] = []
  const open = new RegExp(`<(${tags.join('|')})(?=[\\s>/])[^>]*?(/?)>`, 'g')
  let m: RegExpExecArray | null
  while ((m = open.exec(xml))) {
    const tag = m[1]
    if (m[2] === '/') { out.push({ tag, body: '' }); continue }
    // find the matching close tag, counting nested ones of the same name
    const re = new RegExp(`<${tag}(?=[\\s>/])[^>]*?(/?)>|</${tag}>`, 'g')
    re.lastIndex = open.lastIndex
    let depth = 1, end = -1, r: RegExpExecArray | null
    while ((r = re.exec(xml))) {
      if (r[0].startsWith('</')) { if (--depth === 0) { end = r.index; break } } else if (r[1] !== '/') depth++
    }
    if (end < 0) break
    out.push({ tag, body: xml.slice(open.lastIndex, end) })
    open.lastIndex = end + tag.length + 3
  }
  return out
}

function table(body: string): string[][] {
  const rows: string[][] = []
  for (const tr of children(body, ['w:tr'])) {
    const cells: string[] = []
    for (const tc of children(tr.body, ['w:tc'])) {
      const span = Number(/<w:gridSpan w:val="(\d+)"/.exec(tc.body)?.[1] ?? 1)
      // a cell's paragraphs (and any table inside it) as lines of text
      const text = children(tc.body, ['w:p', 'w:tbl']).map((c) => (c.tag === 'w:tbl' ? table(c.body).map((r) => r.join(' | ')).join('\n') : textOf(c.body))).filter(Boolean).join('\n')
      cells.push(text)
      for (let i = 1; i < span && i < 50; i++) cells.push('')
    }
    if (cells.some(Boolean)) rows.push(cells)
  }
  const width = Math.max(0, ...rows.map((r) => r.length))
  return rows.map((r) => [...r, ...Array(width - r.length).fill('')])
}

/** The blocks of a .docx; throws when the file is not a Word document. */
export function readDocx(buf: Buffer): DocBlock[] {
  let files: Map<string, Buffer>
  try { files = unzip(buf) } catch { throw new Error('This is not a Word (.docx) file') }
  const doc = files.get('word/document.xml')?.toString('utf8')
  if (!doc) throw new Error('This is not a Word (.docx) file')
  const body = /<w:body>([\s\S]*)<\/w:body>/.exec(doc)?.[1] ?? doc
  const out: DocBlock[] = []
  for (const c of children(body, ['w:p', 'w:tbl'])) {
    if (c.tag === 'w:tbl') { const rows = table(c.body); if (rows.length) out.push({ t: 'table', rows }); continue }
    const text = textOf(c.body)
    if (!text) continue
    const style = /<w:pStyle w:val="([^"]+)"/.exec(c.body)?.[1] ?? ''
    out.push({ t: /^(Heading|Title|Subtitle)/i.test(style) ? 'h' : 'p', text })
    if (out.length > 2000) break
  }
  return out
}
