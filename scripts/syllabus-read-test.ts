// Reading an uploaded syllabus (PDF, Word, Excel, CSV, text) into modules and topics. No database.
import assert from 'node:assert/strict'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { toXlsx, zip } from '@/lib/export/formats'
import { readSyllabusTopics, SYLLABUS_SAMPLE, syllabusSampleCsv, syllabusSampleXlsx } from '@/lib/import/syllabus'

const lines = ['AutoCAD Course Syllabus', 'Module 1: Introduction', '1. Interface and workspace', '2. Drawing units', 'Module 2: Drawing', '• Lines and polylines', '• Circles, arcs', 'Page 1 of 2']
const expected = [
  { module: 'Module 1: Introduction', title: 'Interface and workspace' }, { module: 'Module 1: Introduction', title: 'Drawing units' },
  { module: 'Module 2: Drawing', title: 'Lines and polylines' }, { module: 'Module 2: Drawing', title: 'Circles, arcs' },
]
const check = (name: string, got: { module: string | null; title: string }[], want = expected) => {
  // a leading title line before the first module is a topic without a module: allowed, left for the person to remove
  const g = got.filter((t) => t.module)
  assert.deepEqual(g, want, `${name}: ${JSON.stringify(got)}`)
  console.log(`ok ${name} (${got.length})`)
}

async function main() {
  check('text', await readSyllabusTopics('s.txt', Buffer.from(lines.join('\n'))))

  const pdf = await PDFDocument.create(); const font = await pdf.embedFont(StandardFonts.Helvetica); const page = pdf.addPage()
  lines.map((l) => l.replace('•', '-')).forEach((l, i) => page.drawText(l, { x: 50, y: 750 - i * 20, size: 12, font }))
  check('pdf', await readSyllabusTopics('s.pdf', Buffer.from(await pdf.save())))

  check('csv', await readSyllabusTopics('s.csv', Buffer.from('S.No,Module,Topic,Hours\n1,Module 1: Introduction,Interface and workspace,2\n2,,Drawing units,2\n3,Module 2: Drawing,Lines and polylines,3\n4,,"Circles, arcs",3\n')))

  const xlsx = toXlsx({ title: 'Syllabus', columns: [{ label: 'Unit' }, { label: 'Topics' }], rows: [['Module 1: Introduction', 'Interface and workspace'], ['', 'Drawing units'], ['Module 2: Drawing', 'Lines and polylines'], ['', 'Circles, arcs']] })
  check('xlsx', await readSyllabusTopics('s.xlsx', xlsx))

  const p = (t: string, extra = '') => `<w:p><w:pPr>${extra}</w:pPr><w:r><w:t>${t}</w:t></w:r></w:p>`
  const h = (t: string) => p(t, '<w:pStyle w:val="Heading1"/>'), li = (t: string) => p(t, '<w:numPr><w:ilvl w:val="0"/></w:numPr>')
  const doc = `<?xml version="1.0"?><w:document xmlns:w="x"><w:body>${p('AutoCAD Course')}${h('Introduction')}${li('Interface and workspace')}${li('Drawing units')}${h('Drawing')}${li('Lines and polylines')}${li('Circles, arcs')}</w:body></w:document>`
  const docx = zip([{ name: '[Content_Types].xml', data: Buffer.from('<Types/>') }, { name: 'word/document.xml', data: Buffer.from(doc) }])
  check('docx', await readSyllabusTopics('s.docx', docx), expected.map((t) => ({ ...t, module: t.module.replace(/^Module \d: /, '') })))

  // the sample sheets read back as their own rows
  let mod = ''
  const want = SYLLABUS_SAMPLE.rows.map(([m, t]) => { if (m) mod = String(m); return { module: mod, title: String(t) } })
  check('sample xlsx', await readSyllabusTopics('syllabus-sample.xlsx', syllabusSampleXlsx()), want)
  check('sample csv', await readSyllabusTopics('syllabus-sample.csv', syllabusSampleCsv()), want)

  await assert.rejects(readSyllabusTopics('p.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0])), /picture/)
  console.log('syllabus-read: all passed')
}
main().catch((e) => { console.error(e); process.exit(1) })
