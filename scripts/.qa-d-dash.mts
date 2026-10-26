import { launch, login, BM, SA, BASE, shot, bodyText, dump, sleep } from './.qa-d-lib.mts'
const cred = process.argv[2] === 'sa' ? SA : BM
const b = await launch()
const { page } = await login(b, cred.email, cred.pw)
await page.goto(BASE + '/dashboard', { waitUntil: 'networkidle' })
const n = await page.locator('button.myday-tile').count()
for (let i = 0; i < n; i++) {
  await page.goto(BASE + '/dashboard', { waitUntil: 'networkidle' })
  const tile = page.locator('button.myday-tile').nth(i)
  const label = (await tile.innerText()).replace(/\s+/g, ' ')
  await tile.click(); await page.waitForLoadState('networkidle'); await sleep(800)
  const t = await bodyText(page)
  const m = /Showing (\d+)[–-](\d+) of (\d+)[a-z ]*|No [a-z ]+ (?:yet|found|match)[^.]*/i.exec(t)
  console.log(`[${label}] -> ${page.url().replace(BASE, '')} :: ${m ? m[0] : '(no count)'}`)
}
// KPI cards & date chips
await page.goto(BASE + '/dashboard', { waitUntil: 'networkidle' })
for (const chip of ['Today', 'Yesterday', 'This week', 'Last month', 'This year']) {
  await page.getByRole('button', { name: chip, exact: true }).first().click(); await page.waitForLoadState('networkidle'); await sleep(800)
  const t = await bodyText(page)
  console.log(chip, '::', /Showing.{0,40}/.exec(t)?.[0], '|', /New enquiries \S+ \S+ [^R]{0,40}/.exec(t)?.[0], '|', /Fees collected \S+ \S+/.exec(t)?.[0])
}
await page.getByRole('button', { name: 'Custom', exact: true }).first().click(); await sleep(800)
await shot(page, 'dash-custom'); console.log('custom popup:', (await page.locator('.modal-card, .popover, [role=dialog]').allInnerTexts()).join('|').replace(/\s+/g, ' ').slice(0, 300))
await b.close(); dump()
