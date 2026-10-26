import { launch, BASE, SHOTS, shot, bodyText, dump, sleep, watch } from './.qa-d-lib.mts'
import { readFileSync, writeFileSync } from 'fs'
const S = JSON.parse(readFileSync(`${SHOTS}/student.json`, 'utf8'))
const NEW = 'QaD-Student-2026x'
const b = await launch()
const ctx = await b.newContext({ viewport: { width: 390, height: 844 } }); const page = await ctx.newPage(); watch(page); page.setDefaultTimeout(15000)
const signin = async (pw: string) => { await page.goto(BASE + '/login', { waitUntil: 'networkidle' }); await page.getByLabel('Email').fill(S.email); await page.locator('input[name=password]').fill(pw); await page.getByRole('button', { name: 'Sign in' }).click(); await sleep(3000); return !/login/.test(page.url()) }
let cur = ''
for (const pw of [NEW, S.pw, 'J7iwoTKYPugX', '9UgCZQFzu2oy']) { if (await signin(pw)) { cur = pw; break } }
console.log('works with', cur === NEW ? 'NEW' : cur ? 'temp ' + cur : 'NONE', '| forced?', await page.getByText('Set a new password').isVisible().catch(() => false))
const cp = async (c: string, n: string, r: string) => {
  await page.getByLabel('Current password').fill(c); await page.getByLabel('New password', { exact: true }).fill(n); await page.getByLabel('Repeat new password').fill(r)
  await page.getByRole('button', { name: 'Change password' }).click(); await sleep(2500)
  const v = await page.locator('form :invalid').evaluateAll((e) => e.map((x) => (x as HTMLInputElement).validationMessage).join(';'))
  return `alert="${await page.locator('[role=alert]').innerText().catch(() => '')}" status="${await page.locator('[role=status]').innerText().catch(() => '')}" native="${v}" url=${page.url()}`
}
if (cur && cur !== NEW && await page.getByText('Set a new password').isVisible().catch(() => false)) {
  console.log('mismatch ->', await cp(cur, NEW, NEW + 'x'))
  console.log('letters only ->', await cp(cur, 'abcdefghijk', 'abcdefghijk'))
  console.log('same as temp ->', await cp(cur, cur, cur))
  console.log('wrong current ->', await cp('wrong-one-12', NEW, NEW))
  console.log('good ->', await cp(cur, NEW, NEW))
  await sleep(2000); console.log('then page:', page.url(), (await bodyText(page)).slice(0, 150))
  await shot(page, 'qad-after-pwchange')
}
console.log('login with NEW now ->', await signin(NEW), page.url(), (await bodyText(page)).slice(0, 120))
await b.close(); dump()
