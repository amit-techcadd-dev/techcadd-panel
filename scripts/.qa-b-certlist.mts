import { browser, login, USERS, SHOT, BASE } from './.qa-b-lib.mts'
const [who, filter] = process.argv.slice(2)
const b = await browser()
const { page, errs } = await login(b, USERS[who as 'hd'])
await page.goto(BASE + '/certificate-requests', { waitUntil: 'networkidle' })
if (filter) { await page.locator('main button', { hasText: new RegExp('^' + filter) }).first().click(); await page.waitForTimeout(1500) }
const x = await page.locator('main').innerText(); const i = x.indexOf('Student\tCourse'); console.log(x.slice(i, i + 3000))
await page.screenshot({ path: `${SHOT}/certlist-${who}.png` })
console.log(errs.filter(e => !e.includes('icon') && !e.includes('404 (Not Found)')))
await b.close()
