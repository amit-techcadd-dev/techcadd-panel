import { launch, login, U, shot, mainText, BASE } from './.qa-c-lib.mts'
const who = process.argv[2] as keyof typeof U
const b = await launch()
const { page, errs } = await login(b, U[who])
console.log('URL after login', page.url())
await page.locator('a.nav-item').first().waitFor(); const items = await page.locator('a.nav-item').evaluateAll((as) => as.map((a) => [a.textContent?.trim(), a.getAttribute('href')]))
console.log(JSON.stringify(items))
for (const [, href] of items) {
  if (!href) continue
  await page.goto(BASE + href, { waitUntil: 'networkidle' })
  await shot(page, `survey-${who}-${href.replace(/\W+/g, '_')}`)
  console.log('==== ', href, '\n', (await mainText(page)).slice(0, 1200))
}
console.log('ERRS', errs)
await b.close()
