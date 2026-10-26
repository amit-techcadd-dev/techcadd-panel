import { launch, login, U, shot, BASE } from './.qa-c-lib.mts'
const b = await launch()
const { page, errs } = await login(b, U.trainer)
await page.goto(BASE + '/recycle-bin', { waitUntil: 'networkidle' })
console.log('recycle bin:', (await page.locator('main').innerText()).split('\n').filter((l) => /QA-C|empty|Note|Test/i.test(l)))
await page.goto(BASE + '/my-classes', { waitUntil: 'networkidle' })
await page.locator('.tp-batch', { hasText: 'QA-C Evening' }).click(); await page.waitForTimeout(1500)
await page.getByRole('tab', { name: 'Calendar' }).click(); await page.waitForTimeout(1500)
const cal = page.locator('.tp-cal')
for (const d of ['21', '22', '23', '25']) {
  const btn = cal.locator('button', { has: page.locator('em', { hasText: new RegExp(`^${d}$`) }) })
  console.log(`day ${d}:`, (await btn.innerText()).replace(/\n/g, ' | '), 'disabled:', await btn.isDisabled())
  if (!(await btn.isDisabled())) { await btn.click(); await page.waitForTimeout(300); console.log('   detail:', (await page.locator('.tp-cal-day').innerText()).replace(/\n/g, ' | ')) }
}
await shot(page, 't5-calendar')
await page.getByRole('tab', { name: 'Students' }).click(); await page.waitForTimeout(800)
console.log('students:', (await page.locator('.tp-body table').innerText()).replace(/\t/g, ' '))
console.log(errs.filter((e) => !e.includes('404')))
await b.close()
