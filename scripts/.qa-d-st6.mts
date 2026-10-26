import { launch, login, BASE, SHOTS, shot, bodyText, dump, sleep } from './.qa-d-lib.mts'
import { readFileSync, writeFileSync } from 'fs'
import { isValidAadhaar } from '../modules/people/aadhaar'
import { card, secureQr } from './fake-aadhaar'
const S = JSON.parse(readFileSync(`${SHOTS}/student.json`, 'utf8'))
const AAD = ['0','1','2','3','4','5','6','7','8','9'].map((d) => `34567890123${d}`).find(isValidAadhaar)!
const BADAAD = ['0','1','2','3','4','5','6','7','8','9'].map((d) => `34567890123${d}`).find((x) => !isValidAadhaar(x))!
const last4 = AAD.slice(-4)
writeFileSync(`${SHOTS}/random.png`, readFileSync(`${SHOTS}/proof.png`))
const wrong = await card(secureQr('Somebody Else', '14-05-2002', last4)); writeFileSync(`${SHOTS}/card-wrong.png`, wrong.png)
const right = await card(secureQr(S.name, '14-05-2002', last4)); writeFileSync(`${SHOTS}/card-right.jpg`, right.jpg)
const wrongNo = await card(secureQr(S.name, '14-05-2002', '0000')); writeFileSync(`${SHOTS}/card-wrongno.png`, wrongNo.png)
writeFileSync(`${SHOTS}/fake.pdf`, 'not really a pdf')
const b = await launch()
const { page } = await login(b, S.email, S.pw, { width: 390, height: 844 })
await sleep(1500)
const wiz = page.locator('.pf-wiz')
const err = async () => (await wiz.locator('[role=alert]').innerText({ timeout: 1500 }).catch(() => '')).replace(/\s+/g, ' ')
console.log('wizard visible', await wiz.isVisible())
// photo: random picture
await wiz.locator('input[type=file]').first().setInputFiles(`${SHOTS}/random.png`); await sleep(6000)
console.log('photo random ->', (await wiz.innerText()).replace(/\s+/g, ' ').slice(0, 500))
await shot(page, 'qad-photo-random')
await wiz.getByRole('button', { name: 'Skip' }).click(); await sleep(500)
const inp = wiz.getByRole('textbox', { name: 'Aadhaar number' })
await inp.fill(BADAAD); await wiz.getByRole('button', { name: 'Save number' }).click(); await sleep(2000); console.log('bad aadhaar', BADAAD, '->', await err())
await inp.fill('1234'); console.log('short aadhaar button disabled?', await wiz.getByRole('button', { name: 'Save number' }).isDisabled())
await inp.fill(AAD); await wiz.getByRole('button', { name: 'Save number' }).click(); await sleep(2500); console.log('good aadhaar ->', await err(), '| toast', (await page.locator('.pt-toast, .toast, [role=status]').allInnerTexts()).join('|'))
await sleep(1000)
console.log('wizard now:', (await wiz.innerText().catch(() => 'gone')).replace(/\s+/g, ' ').slice(0, 250))
const up = async (f: string) => { await wiz.locator('input[type=file]').setInputFiles(f); await sleep(9000); return await err() }
if (!(await wiz.locator('input[type=file]').count())) { await wiz.getByRole('button', { name: /Aadhaar card/ }).click().catch(() => {}); await sleep(500) }
console.log('card random picture ->', await up(`${SHOTS}/random.png`)); await shot(page, 'qad-card-random')
console.log('card fake pdf ->', await up(`${SHOTS}/fake.pdf`))
console.log('card wrong name ->', await up(`${SHOTS}/card-wrong.png`))
console.log('card wrong last4 ->', await up(`${SHOTS}/card-wrongno.png`))
console.log('card right ->', await up(`${SHOTS}/card-right.jpg`)); await shot(page, 'qad-card-right')
await sleep(1500)
console.log('after:', (await wiz.innerText().catch(() => 'wizard gone')).replace(/\s+/g, ' ').slice(0, 200))
await page.goto(`${BASE}/?tab=documents`, { waitUntil: 'networkidle' }); await sleep(800)
console.log('docs profile:', /My profile.{0,400}/.exec(await bodyText(page))?.[0])
await b.close(); dump()
