import { browser, login, USERS, SHOT, openFees, tab, mainText } from './.qa-b-lib.mts'
const [reg, ...tries] = process.argv.slice(2)
const b = await browser()
const { page, errs } = await login(b, USERS.acc)
await openFees(page, reg)
await tab(page, 'Payment plan')
const sec = page.locator('main')
const show = async (label: string) => {
  const x = await sec.innerText(); const i = x.indexOf('Fee type'); 
  console.log(label, '| alert', (await page.locator('main [role=alert]').allInnerTexts()).join(' / '), '| toast', (await page.locator('.toast').allInnerTexts()).join(' / '), '\n   ', x.slice(i, i + 700).replace(/\n+/g, ' ¦ '))
}
for (const t of tries) {
  const [type, pattern, count, first, save] = t.split('|')
  await page.locator('select[name=planType]').selectOption(type)
  if (pattern) await page.locator('select[name=planPattern]').selectOption(pattern).catch(() => {})
  if (count) { const c = page.locator('input[name=planCount]'); await c.fill(''); await c.pressSequentially(count) }
  if (first) await page.locator('input[name=planFirstDue]').fill(first).catch(() => {})
  await page.waitForTimeout(300)
  if (save) { await page.getByRole('button', { name: 'Save plan' }).click(); await page.waitForTimeout(2500) }
  await show(JSON.stringify(t))
}
await page.screenshot({ path: `${SHOT}/plan-${reg}.png` })
await page.reload({ waitUntil: 'networkidle' })
const t = await mainText(page); const i = t.indexOf('Installments\n'); console.log(t.slice(0, t.indexOf('Overview')), t.slice(i, i + 500))
console.log(errs.filter(e => !e.includes('icon') && !e.includes('404 (Not Found)')))
await b.close()
