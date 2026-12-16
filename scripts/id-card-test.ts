// The ID card PDF (no database): two pages at the card's real size, whatever the photo or the name.
import { PDFDocument } from 'pdf-lib'
import sharp from 'sharp'
import { idCardPdf } from '../lib/id-card-pdf'

let failed = 0
const check = (n: string, ok: boolean, x = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x ? ' - ' + x : ''}`); if (!ok) failed++ }
const v = { name: 'Asha Rani', course: 'MERN Stack', regNo: 'TCD/4009/125', enrolledOn: '2026-01-05', validUntil: '2026-07-05', campus: 'Mohali', photoUrl: null }
const verifyUrl = 'https://example.test/login'
const images = (d: PDFDocument) => d.context.enumerateIndirectObjects().filter(([, o]) => String(o).includes('/DCTDecode')).length

async function main() {
  const picture = sharp({ create: { width: 500, height: 700, channels: 3, background: '#c08a60' } })
  for (const type of ['jpeg', 'png', 'webp'] as const) {
    const d = await PDFDocument.load(await idCardPdf(v, { photo: await picture.clone().toFormat(type).toBuffer(), verifyUrl }))
    const { width, height } = d.getPage(0).getSize()
    check(`a ${type} photo: front and back, 85.6 x 54 mm, with the photo`, d.getPageCount() === 2 && Math.abs(width * 25.4 / 72 - 85.6) < 0.01 && Math.abs(height * 25.4 / 72 - 54) < 0.01 && images(d) === 1)
  }
  check('no photo: the card is still made', images(await PDFDocument.load(await idCardPdf(v, { photo: null, verifyUrl }))) === 0)
  check('an unreadable photo: the card is still made, without it', images(await PDFDocument.load(await idCardPdf(v, { photo: Buffer.from('not a picture'), verifyUrl }))) === 0)
  const long = await idCardPdf({ ...v, name: 'ਹਰਪ੍ਰੀਤ ਕੌਰ', course: 'Advanced Diploma in Computer Aided Design, Drafting and Building Information Modelling' }, { photo: null, verifyUrl })
  check('a Punjabi name and a very long course', (await PDFDocument.load(long)).getPageCount() === 2)
  console.log(failed ? `\n${failed} FAILED` : '\nall checks passed')
  process.exitCode = failed ? 1 : 0
}
main()
