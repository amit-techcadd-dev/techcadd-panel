import { browser, login, USERS, shot, text } from './.qa-b-lib.mts'
const b = await browser()
for (const k of ['acc','sup','hd'] as const) {
  const { page, errs } = await login(b, USERS[k])
  await page.waitForTimeout(2000)
  console.log('=== ' + k, await page.locator('a.nav-item').count(), await page.locator('aside').count())
  const links = await page.locator('a').evaluateAll((as) => as.map((a) => (a.textContent||'').trim() + ' -> ' + a.getAttribute('href')))
  console.log(links.join('\n'))
  await page.screenshot({ path: `C:/Users/I9/AppData/Local/Temp/claude/D--Techcadd-prpject-web-app-techcadd-panel/8fbc8165-0939-4dac-b2b7-ca4a914c2ef3/scratchpad/qa-b/${k}-home.png` })
}
await b.close()
