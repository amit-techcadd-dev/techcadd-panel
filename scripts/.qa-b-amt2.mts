import { browser, login, USERS, SHOT, openFees, tab, mainText } from './.qa-b-lib.mts'
const b = await browser()
const { page } = await login(b, USERS.cou)
await openFees(page, process.argv[2])
await tab(page, 'Record payment')
const f = page.locator('.pay-form')
console.log(await f.locator('.pay-chips').innerText())
for (const v of ['9900', '9899']) {
  await f.locator('input[name=amount]').fill(v)
  await f.locator('select[name=mode]').selectOption({ label: 'Cash' })
  await f.locator('select[name=given]').selectOption('online')
  await f.locator('textarea[name=remark]').fill('test')
  await f.locator('button.primary').click(); await page.waitForTimeout(300)
  console.log(v, '| summary', (await f.locator('.pay-summary').innerText()).split('\n').pop(), '| alert', await f.locator('[role=alert]').innerText().catch(() => ''))
}
await f.locator('.pay-chips button').last().click()
console.log('chip ->', await f.locator('input[name=amount]').inputValue(), (await f.locator('.pay-summary').innerText()).split('\n').pop())
if (process.argv[3] === 'save') {
  await f.locator('button.primary').click(); await page.waitForTimeout(3000)
  console.log('alert', await f.locator('[role=alert]').innerText().catch(() => ''), 'done', await page.locator('.pay-done').innerText().catch(() => ''))
  await page.reload({ waitUntil: 'networkidle' }); const t = await mainText(page); console.log(t.slice(0, t.indexOf('Overview')))
}
await b.close()
