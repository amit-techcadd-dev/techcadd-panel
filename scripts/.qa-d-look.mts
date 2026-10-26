import { launch, login, BM, SA, ST, BASE, shot, bodyText, dump, sleep } from './.qa-d-lib.mts'
const [who, ...paths] = process.argv.slice(2)
const cred = who === 'sa' ? SA : who === 'st' ? ST : BM
const b = await launch()
const { page } = await login(b, cred.email, cred.pw)
for (const p of paths) {
  await page.goto(BASE + p, { waitUntil: 'networkidle' }); await sleep(800)
  await shot(page, `look-${who}-${p.replace(/\W+/g, '_')}`)
  console.log('=====', p, '\n', (await page.locator('main').innerText().catch(() => bodyText(page))).replace(/\n+/g, ' ¦ ').slice(0, 2500))
}
await b.close(); dump()
