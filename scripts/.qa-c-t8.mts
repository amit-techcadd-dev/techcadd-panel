import { launch, login, U, BASE } from './.qa-c-lib.mts'
const b = await launch()
const { page } = await login(b, U.trainer)
await page.goto(BASE + '/my-classes', { waitUntil: 'networkidle' })
await page.locator('.tp-batch', { hasText: 'QA-C Evening' }).click(); await page.waitForTimeout(1500)
await page.getByRole('tab', { name: 'Students' }).click(); await page.waitForTimeout(800)
console.log((await page.locator('tr', { hasText: 'Amit Kumar' }).innerText()).replace(/[\n\t]+/g, ' | '))
await b.close()
