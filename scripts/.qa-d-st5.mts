import { launch, login, ST, BASE, SHOTS, shot, bodyText, dump, sleep } from './.qa-d-lib.mts'
import { readFileSync } from 'fs'
const S = JSON.parse(readFileSync(`${SHOTS}/student.json`, 'utf8'))
const b = await launch()
const { page, ctx } = await login(b, S.email, S.pw, { width: 390, height: 844 })
await page.goto(`${BASE}/?tab=documents`, { waitUntil: 'networkidle' }); await sleep(800)
console.log('cert card:', (await page.locator('.pt-doc').nth(1).innerText()).replace(/\s+/g, ' '))
await page.goto(`${BASE}/?tab=fees`, { waitUntil: 'networkidle' }); await sleep(800)
const l2 = page.getByRole('button', { name: 'Later' }); if (await l2.isVisible().catch(() => false)) { await l2.click(); await sleep(300) }
const pdfHref = await page.getByRole('link', { name: 'Download PDF' }).first().getAttribute('href')
const r = await page.request.get(BASE + pdfHref); console.log('pdf', pdfHref, r.status(), r.headers()['content-type'], r.headers()['content-disposition'], (await r.body()).length)
const dl = page.waitForEvent('download', { timeout: 15000 }).catch(() => null)
await page.getByRole('link', { name: 'Download PDF' }).first().click(); const d = await dl; console.log('download', d?.suggestedFilename(), page.url())
const [pop] = await Promise.all([ctx.waitForEvent('page'), page.getByRole('link', { name: 'View', exact: true }).first().click()])
await pop.waitForLoadState('networkidle'); await sleep(800)
console.log('view receipt:', pop.url(), (await bodyText(pop)).slice(0, 200)); await shot(pop, 'qad-receipt-390')
const sw = await pop.evaluate(() => document.documentElement.scrollWidth - window.innerWidth); console.log('receipt hscroll', sw)
// other student's receipt -> must be refused
const other = await page.request.get(BASE + '/receipts/RCP-DEMO-2026-27-00001'); console.log('other student receipt', other.status(), (await other.text()).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 150))
const otherPdf = await page.request.get(BASE + '/receipts/RCP-DEMO-2026-27-00001/pdf'); console.log('other pdf', otherPdf.status(), otherPdf.headers()['content-type'])
// staff page as student
for (const p of ['/students', '/fees', '/users', '/dashboard', '/registrations/new']) { await page.goto(BASE + p, { waitUntil: 'networkidle' }); console.log('student opens', p, '->', page.url().replace(BASE, ''), (await bodyText(page)).slice(0, 80)) }
await b.close(); dump()
