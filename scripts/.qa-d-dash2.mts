import { launch, login, BM, BASE, shot, bodyText, dump, sleep, issues } from './.qa-d-lib.mts'
const b = await launch()
const { page } = await login(b, BM.email, BM.pw)
for (let k = 0; k < 3; k++) {
  await page.goto(BASE + '/dashboard', { waitUntil: 'networkidle' }); await sleep(1500)
  console.log('load', k, 'errors so far', issues.filter((i) => /418|hydrat/i.test(i)).length)
}
await page.getByRole('button', { name: 'Today', exact: true }).first().click(); await page.waitForLoadState('networkidle'); await sleep(1000)
const t = await bodyText(page)
console.log(/Fees collected \S+/.exec(t)?.[0], '|', /Collected today \S+/.exec(t)?.[0], '|', /In this period \S+/.exec(t)?.[0])
console.log(/New enquiries \S+/.exec(t)?.[0], '|', /New enquiries today \S+/.exec(t)?.[0], /Registrations \d+/.exec(t)?.[0], /Admissions today \S+/.exec(t)?.[0])
await page.goto(BASE + '/collection', { waitUntil: 'networkidle' }); await sleep(800)
console.log('collection:', (await page.locator('main').innerText()).replace(/\s+/g, ' ').slice(0, 900))
await b.close(); dump()
