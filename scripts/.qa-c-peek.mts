import { launch, login, U, shot, mainText, BASE } from './.qa-c-lib.mts'
const who = process.argv[2] as keyof typeof U
const path = process.argv[3] ?? '/'
const b = await launch()
const { page, errs } = await login(b, U[who])
if (path !== '/') await page.goto(BASE + path, { waitUntil: 'networkidle' })
await shot(page, `peek-${who}-${path.replace(/\W+/g, '_')}`)
console.log(page.url()); console.log((await page.locator('body').innerText()).slice(0, 3000))
console.log(await page.locator('a').evaluateAll((as) => as.map((a) => a.className + ' ' + a.getAttribute('href')).slice(0, 60)))
console.log('ERRS', errs)
await b.close()
