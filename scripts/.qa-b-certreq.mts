import { browser, login, USERS, SHOT, BASE } from './.qa-b-lib.mts'
const [who, reg, action] = process.argv.slice(2)
const b = await browser()
const { page, errs } = await login(b, USERS[who as 'hd'])
await page.goto(BASE + '/certificate-requests', { waitUntil: 'networkidle' })
await page.getByPlaceholder(/Search/).first().fill(reg).catch(() => {})
await page.waitForTimeout(1500)
const row = page.locator('tr', { hasText: reg }).first()
console.log('ROW:', (await row.innerText()).replace(/\s+/g, ' '))
const btns = await row.locator('button, a').allInnerTexts(); console.log('ROW BUTTONS', btns)
if (action) {
  await row.getByRole('button', { name: action }).first().click(); await page.waitForTimeout(1500)
  const m = page.locator('.modal-card')
  if (await m.count()) { console.log('MODAL:', await m.innerText()); await page.screenshot({ path: `${SHOT}/certreq-${who}-${reg}.png` }) }
  console.log('toast', await page.locator('.toast').allInnerTexts(), 'alert', await page.locator('[role=alert]').allInnerTexts())
}
console.log(errs.filter(e => !e.includes('icon') && !e.includes('404 (Not Found)')))
await b.close()
