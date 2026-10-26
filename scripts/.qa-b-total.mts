import { browser, login, USERS, SHOT, openFees, tab, mainText } from './.qa-b-lib.mts'
const [reg, ...tries] = process.argv.slice(2)
const b = await browser()
const { page, errs } = await login(b, USERS.acc)
await openFees(page, reg)
await tab(page, 'Change total fees')
for (const t of tries) {
  const [amt, reason] = t.split('|')
  const amtIn = page.getByLabel('New total fees (₹)')
  await amtIn.fill(''); await amtIn.pressSequentially(amt)
  await page.getByLabel('Reason').fill(reason ?? '')
  await page.waitForTimeout(300)
  const hint = await page.locator('main').innerText().then(x => { const i = x.indexOf('New total fees'); return x.slice(i, i + 300).replace(/\n+/g, ' ') })
  await page.getByRole('button', { name: 'Change total fees', exact: true }).last().click()
  await page.waitForTimeout(2500)
  const modal = await page.locator('.modal-card').innerText().catch(() => '')
  console.log(JSON.stringify(t), '| field', await amtIn.inputValue().catch(() => '?'), '| html5:', await amtIn.evaluate((e: HTMLInputElement) => e.validationMessage).catch(() => ''), '| alert', (await page.locator('main [role=alert]').allInnerTexts()).join(' / '), '| toast', (await page.locator('.toast').allInnerTexts()).join(' / '), '| modal', modal.slice(0, 400), '\n   hint:', hint)
  if (modal) { await page.screenshot({ path: `${SHOT}/total-modal.png` }); const c = page.locator('.modal-card').getByRole('button', { name: /confirm|yes|change/i }).last(); if (await c.count()) { await c.click(); await page.waitForTimeout(2500); console.log('  after confirm toast', await page.locator('.toast').allInnerTexts(), 'alert', await page.locator('[role=alert]').allInnerTexts()) } }
}
await page.reload({ waitUntil: 'networkidle' })
const t = await mainText(page); console.log(t.slice(0, t.indexOf('Overview')))
const i = t.indexOf('Installments\n'); console.log(t.slice(i, i + 400))
console.log(errs.filter(e => !e.includes('icon') && !e.includes('404 (Not Found)')))
await b.close()
