import { browser, login, USERS, SHOT, BASE } from './.qa-b-lib.mts'
const who = (process.argv[2] ?? 'acc') as 'acc'
const b = await browser()
const { page, ctx, errs } = await login(b, USERS[who])
for (const no of process.argv.slice(3)) {
  const r = await page.goto(`${BASE}/receipts/${no}`, { waitUntil: 'networkidle' })
  console.log(`\n#### ${no} status ${r?.status()}\n` + (await page.locator('body').innerText()).replace(/\n{2,}/g, '\n').slice(0, 1800))
  await page.screenshot({ path: `${SHOT}/rcpt-${who}-${no}.png`, fullPage: true })
  const links = await page.locator('a').evaluateAll((as) => as.map((a) => a.textContent?.trim() + '->' + a.getAttribute('href')))
  console.log('LINKS', links)
  const pdf = await ctx.request.get(`${BASE}/receipts/${no}/pdf`)
  console.log('PDF', pdf.status(), pdf.headers()['content-type'], pdf.headers()['content-disposition'], (await pdf.body()).length)
}
console.log(errs.filter(e => !e.includes('icon') && !e.includes('404 (Not Found)')))
await b.close()
