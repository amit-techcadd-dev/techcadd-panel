import { launch, BASE, SHOTS, shot, bodyText, dump, sleep, watch } from './.qa-d-lib.mts'
import { readFileSync, writeFileSync } from 'fs'
const S = JSON.parse(readFileSync(`${SHOTS}/student.json`, 'utf8'))
const NEW = 'QaD-Student-2026x'
const b = await launch()
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true }); const page = await ctx.newPage(); watch(page); page.setDefaultTimeout(15000)
await page.goto(BASE + '/login', { waitUntil: 'networkidle' })
await page.getByLabel('Email').fill(S.email.toUpperCase() + '  '); await page.locator('input[name=password]').fill(S.pw)
await page.getByRole('button', { name: 'Sign in' }).click(); await sleep(3000)
console.log('uppercase email login ->', page.url(), (await bodyText(page)).slice(0, 120))
if (/login/.test(page.url())) { await page.getByLabel('Email').fill(S.email); await page.locator('input[name=password]').fill(S.pw); await page.getByRole('button', { name: 'Sign in' }).click(); await sleep(3000) }
const cp = async (cur: string, n: string, r: string) => {
  await page.getByLabel('Current password').fill(cur); await page.getByLabel('New password', { exact: true }).fill(n); await page.getByLabel('Repeat new password').fill(r)
  await page.getByRole('button', { name: 'Change password' }).click(); await sleep(2000)
  return (await bodyText(page)).replace(/.*Change password/, '').slice(0, 200)
}
if (await page.getByText('Set a new password').isVisible().catch(() => false)) {
  console.log('mismatch ->', await cp(S.pw, NEW, NEW + 'x'))
  console.log('weak ->', await cp(S.pw, 'abcdefghij', 'abcdefghij'))
  console.log('short ->', await cp(S.pw, 'ab1', 'ab1'))
  console.log('same as temp ->', await cp(S.pw, S.pw, S.pw))
  console.log('wrong current ->', await cp('wrong-one-1', NEW, NEW))
  await cp(S.pw, NEW, NEW)
  console.log('after change url', page.url(), (await bodyText(page)).slice(0, 200))
  writeFileSync(`${SHOTS}/student.json`, JSON.stringify({ ...S, pw: NEW }))
}
await page.goto(`${BASE}/?tab=documents`, { waitUntil: 'networkidle' }); await sleep(800)
const t = await bodyText(page)
console.log('documents ->', /Course certificate.{0,400}/.exec(t)?.[0])
await shot(page, 'qad-documents')
await page.goto(`${BASE}/?tab=fees`, { waitUntil: 'networkidle' }); await sleep(800)
const l2 = page.getByRole('button', { name: 'Later' }); if (await l2.isVisible().catch(() => false)) { await l2.click(); await sleep(300) }
console.log('fees ->', (await bodyText(page)).slice(0, 500))
const pdf = page.getByRole('link', { name: 'PDF' }).first()
const href = await pdf.getAttribute('href').catch(() => null); console.log('pdf href', href)
if (href) { const r = await page.request.get(BASE + href); console.log('pdf GET', r.status(), r.headers()['content-type'], (await r.body()).length) }
const dlP = page.waitForEvent('download', { timeout: 10000 }).catch(() => null)
await pdf.click().catch(() => {}); const d = await dlP; console.log('download event', d?.suggestedFilename())
await page.getByRole('button', { name: 'View' }).first().click().catch(() => {}); await sleep(1500); await shot(page, 'qad-receipt-view')
console.log('after View url', page.url(), 'pages', ctx.pages().length)
await b.close(); dump()
