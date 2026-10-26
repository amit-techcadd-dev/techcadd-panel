import { launch, login, BM, BASE, SHOTS, shot, bodyText, dump, sleep, watch } from './.qa-d-lib.mts'
import { readFileSync, writeFileSync } from 'fs'
const S = JSON.parse(readFileSync(`${SHOTS}/student.json`, 'utf8'))
const NEW = process.argv[2] ?? 'QaD-Student-2026y'
const b = await launch()
const { page: bm } = await login(b, BM.email, BM.pw)
await bm.goto(`${BASE}/students?tab=students`, { waitUntil: 'networkidle' })
await bm.getByPlaceholder(/Search name, phone, registration ID/).fill(S.name); await sleep(1200)
await bm.locator('tbody tr', { hasText: S.name }).getByRole('button', { name: /Reset the portal password/ }).click()
await bm.locator('.modal-card').getByRole('button', { name: 'Reset password' }).click(); await sleep(2000)
const temp = (await bm.locator('.modal-card code').innerText()).trim(); console.log('temp', temp ? 'got' : 'none')
const ctx = await b.newContext({ viewport: { width: 390, height: 844 } }); const page = await ctx.newPage(); watch(page, ' [student]'); page.setDefaultTimeout(15000)
await page.goto(BASE + '/login', { waitUntil: 'networkidle' }); await page.getByLabel('Email').fill(process.env.UP ? S.email.toUpperCase() + '  ' : S.email); await page.locator('input[name=password]').fill(temp); await page.getByRole('button', { name: 'Sign in' }).click(); await sleep(3000)
console.log('forced?', await page.getByText('Set a new password').isVisible())
const cp = async (c: string, n: string, r: string) => {
  await page.getByLabel('Current password').fill(c); await page.getByLabel('New password', { exact: true }).fill(n); await page.getByLabel('Repeat new password').fill(r)
  await page.getByRole('button', { name: 'Change password' }).click(); await sleep(2500)
  const v = await page.locator('form :invalid').evaluateAll((e) => e.map((x) => (x as HTMLInputElement).validationMessage).join(';')).catch(() => '')
  return `alert="${await page.locator('[role=alert]').filter({ hasText: /./ }).first().innerText({ timeout: 1000 }).catch(() => '')}" native="${v}" url=${page.url()}`
}
console.log('mismatch ->', await cp(temp, NEW, NEW + 'x'))
console.log('letters only ->', await cp(temp, 'abcdefghijk', 'abcdefghijk'))
console.log('same as temp ->', await cp(temp, temp, temp))
if (process.env.SHORT) console.log('short ->', await cp(temp, 'ab1', 'ab1'))
console.log('wrong current ->', await cp('wrong-one-12', NEW, NEW))
console.log('good ->', await cp(temp, NEW, NEW))
await page.goto(BASE + '/?tab=documents', { waitUntil: 'networkidle' }); console.log('docs immediately ->', page.url(), (await bodyText(page)).slice(0, 100))
for (const w of [1, 3, 6]) { await sleep(w * 1000); console.log(`+${w}s`, page.url(), (await bodyText(page)).slice(0, 100)) }
await shot(page, 'qad-after-pwchange')
await page.goto(`${BASE}/?tab=fees`, { waitUntil: 'networkidle' }); console.log('fees nav ->', page.url(), (await bodyText(page)).slice(0, 100))
writeFileSync(`${SHOTS}/student.json`, JSON.stringify({ ...S, pw: NEW }))
await b.close(); dump()
