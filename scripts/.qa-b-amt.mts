import { browser, login, USERS, SHOT, openFees, tab } from './.qa-b-lib.mts'
const b = await browser()
const { page } = await login(b, USERS.cou)
await openFees(page, 'REG-2026-DEMO-0005')
await tab(page, 'Record payment')
const f = page.locator('.pay-form')
for (const v of ['0', '-100', '600.5', '1,000', '25000', '1e3', '99999999999']) {
  await f.locator('input[name=amount]').fill('')
  await f.locator('input[name=amount]').pressSequentially(v)
  await f.locator('select[name=mode]').selectOption({ label: 'Cash' })
  await f.locator('select[name=given]').selectOption('online')
  await f.locator('button.primary').click(); await page.waitForTimeout(400)
  console.log(JSON.stringify(v), '-> field', await f.locator('input[name=amount]').inputValue(), '| summary', (await f.locator('.pay-summary').innerText()).split('\n').pop(), '| alert', await f.locator('[role=alert]').innerText().catch(() => ''))
}
await b.close()
