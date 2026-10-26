import { launch, login, SA, shot, bodyText, dump, sleep } from './.qa-d-lib.mts'
const b = await launch()
const { page } = await login(b, SA.email, SA.pw)
await sleep(3000)
console.log(page.url()); console.log((await bodyText(page)).slice(0, 1500))
await shot(page, 'sa-after-login')
console.log(await page.content().then(c=>c.length))
await b.close(); dump()
