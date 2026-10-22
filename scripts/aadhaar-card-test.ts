// Aadhaar card check: made-up cards only (no real Aadhaar data). A secure QR is built the way UIDAI does (fields
// separated by 0xFF, a photo and a signature at the end, gzip, one long decimal number), drawn on a card-sized
// picture as a PNG and as a JPEG photo, and read back; an old XML QR, a QR that is not Aadhaar, a blank picture and a
// PDF are checked too.
import { PNG } from 'pngjs'
import { card, secureQr } from './fake-aadhaar'
import { checkAadhaarCard, parseAadhaarQr, sameName } from '../modules/people/aadhaar-card'

let failed = 0
const check = (n: string, ok: boolean, x = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x ? ' - ' + x : ''}`); if (!ok) failed++ }

async function main() {
  const asha = { firstName: 'Asha', lastName: 'Rani', dob: '2001-05-14', aadhaarLast4: '4321' }
  const sq = secureQr('Asha Rani', '14-05-2001', '4321')
  const parsed = parseAadhaarQr(sq)
  check('a secure QR is read: name, date of birth, last 4 digits', parsed?.kind === 'secure' && parsed.name === 'Asha Rani' && parsed.dob === '2001-05-14' && parsed.last4 === '4321', JSON.stringify(parsed))

  const c = await card(sq)
  let r = checkAadhaarCard(c.png, 'image/png', asha)
  check('a card picture (PNG) whose name, birth date and number agree is verified', r.status === 'verified' && r.cardName === 'Asha Rani', JSON.stringify(r))
  r = checkAadhaarCard(c.jpg, 'image/jpeg', asha)
  check('the same card as a JPEG photo is verified', r.status === 'verified', JSON.stringify(r))

  r = checkAadhaarCard(c.png, 'image/png', { ...asha, firstName: 'Meena' })
  check('another student’s name: mismatch, and the card’s name is said', r.status === 'mismatch' && r.problems.some((p) => p.includes('“Asha Rani”') && p.includes('“Meena Rani”')), r.problems.join(' | '))
  r = checkAadhaarCard(c.png, 'image/png', { ...asha, dob: '2001-06-14' })
  check('a different date of birth: mismatch', r.status === 'mismatch' && /date of birth on the card is 14-05-2001/.test(r.problems.join()), r.problems.join(' | '))
  r = checkAadhaarCard(c.png, 'image/png', { ...asha, aadhaarLast4: '9999' })
  check('a different Aadhaar number: mismatch', r.status === 'mismatch' && /ends in 4321/.test(r.problems.join()), r.problems.join(' | '))
  r = checkAadhaarCard(c.png, 'image/png', { firstName: 'Asha', lastName: 'Rani' })
  check('no birth date or number on record: the name alone decides', r.status === 'verified')

  // names as people type them
  check('a middle name on the card still matches', sameName('Ravi Sharma', 'Ravi Kumar Sharma'))
  check('initials match', sameName('R. K. Sharma', 'Ravi Kumar Sharma'))
  check('order and case do not matter', sameName('sharma ravi', 'RAVI SHARMA'))
  check('a small spelling difference matches', sameName('Gurpreet Kaur', 'Gurprit Kaur'))
  check('Mr / Smt and the like are ignored', sameName('Sunita Devi', 'Smt. Sunita Devi'))
  check('a different first name does not match', !sameName('Sunita Devi', 'Anita Devi'))
  check('a different surname does not match', !sameName('Ravi Sharma', 'Ravi Verma'))

  // the older XML QR
  const x = await card('<?xml version="1.0" encoding="UTF-8"?><PrintLetterBarcodeData uid="234567894321" name="Asha Rani" gender="F" yob="2001" dob="14/05/2001" pc="141001"/>')
  r = checkAadhaarCard(x.png, 'image/png', asha)
  check('an older card (XML QR) is verified', r.status === 'verified', JSON.stringify(r))

  // what is not an Aadhaar card
  r = checkAadhaarCard((await card('https://example.com/menu')).png, 'image/png', asha)
  check('a QR that is not Aadhaar is refused as such', r.status === 'unreadable' && /not an Aadhaar QR/.test(r.problems[0]), r.problems[0])
  const blank = new PNG({ width: 800, height: 500 }); blank.data.fill(255)
  r = checkAadhaarCard(PNG.sync.write(blank), 'image/png', asha)
  check('a picture without a QR is refused with how to take a better photo', r.status === 'unreadable' && /could not be read/.test(r.problems[0]))
  r = checkAadhaarCard(Buffer.from('%PDF-1.7 ...'), 'application/pdf', asha)
  check('a PDF asks for a photo or screenshot instead', r.status === 'unreadable' && /password/.test(r.problems[0]))

  console.log(failed ? `\n${failed} FAILED` : '\nall checks passed')
  process.exitCode = failed ? 1 : 0
}
main()
