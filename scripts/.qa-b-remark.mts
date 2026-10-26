import { browser, login, USERS, SHOT, BASE, openFees, tab } from './.qa-b-lib.mts'
const b = await browser()
{
  const { page } = await login(b, USERS.acc)
  await openFees(page, 'REG-2026-DEMO-0007')
  await tab(page, 'Raise a remark')
  const sel = page.locator('main select').last()
  console.log(await sel.locator('option').allInnerTexts())
  await page.getByRole('button', { name: 'Send remark' }).click(); await page.waitForTimeout(800)
  console.log('empty ->', await page.locator('main [role=alert]').allInnerTexts())
  await sel.selectOption({ index: 1 })
  await page.getByLabel('What is wrong').fill('Cash amount does not match the day book; please check.')
  await page.getByRole('button', { name: 'Send remark' }).dblclick(); await page.waitForTimeout(2500)
  console.log('toast', await page.locator('.toast').allInnerTexts(), await page.locator('main [role=alert]').allInnerTexts())
  const x = await page.locator('main').innerText(); const i = x.indexOf('Remark'); console.log(x.slice(i, i + 800))
}
{
  const { page } = await login(b, USERS.cou)
  await openFees(page, 'REG-2026-DEMO-0007')
  const x = await page.locator('main').innerText(); const i = x.indexOf('Remarks'); console.log('COUNSELOR SEES:', i >= 0 ? x.slice(i, i + 600) : 'no remarks section on fee page')
  await page.screenshot({ path: SHOT + '/remark-cou.png' })
  const fix = page.getByRole('button', { name: 'Mark fixed' }).first()
  if (await fix.count()) {
    await fix.click(); await page.getByRole('button', { name: 'Mark fixed' }).last().click(); await page.waitForTimeout(800)
    console.log('empty fix ->', await page.locator('main [role=alert]').allInnerTexts())
    await page.locator('textarea').last().fill('Checked day book; amount was right, receipt correct.')
    await page.getByRole('button', { name: 'Mark fixed' }).last().click(); await page.waitForTimeout(2500)
    console.log('toast', await page.locator('.toast').allInnerTexts())
  }
  await page.goto(BASE + '/fees', { waitUntil: 'networkidle' })
  const y = await page.locator('main').innerText(); const j = y.indexOf('emark'); console.log('FEES LIST remark area:', j >= 0 ? y.slice(j - 50, j + 400) : 'none')
}
await b.close()
