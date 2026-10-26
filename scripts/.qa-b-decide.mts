import { browser, login, USERS, SHOT, BASE } from './.qa-b-lib.mts'
const who = process.argv[2] as 'acc'
const acts = process.argv.slice(3) // REG|approve  REG|reject|reason
const b = await browser()
const { page, errs } = await login(b, USERS[who])
await page.goto(BASE + '/fees', { waitUntil: 'networkidle' })
const panel = page.locator('.fee-requests')
console.log('PANEL:', await panel.innerText().catch(() => 'none'))
for (const a of acts) {
  const [reg, act, why] = a.split('|')
  const row = panel.locator('tr', { hasText: reg }).first()
  if (act === 'approve') await row.getByRole('button', { name: 'Approve' }).click()
  else {
    await row.getByRole('button', { name: 'Reject' }).click()
    const m = page.locator('.modal-card'); await m.locator('textarea').fill(why ?? '')
    await m.getByRole('button', { name: 'Reject request' }).click(); await page.waitForTimeout(1500)
    console.log(' modal alert', await m.locator('[role=alert]').allInnerTexts().catch(() => []))
    if (!why) { await m.locator('textarea').fill('Not eligible for scholarship'); await m.getByRole('button', { name: 'Reject request' }).click() }
  }
  await page.waitForTimeout(2500)
  console.log(a, 'toast', await page.locator('.toast').allInnerTexts(), 'alert', await page.locator('main [role=alert]').allInnerTexts())
}
await page.reload({ waitUntil: 'networkidle' })
console.log('PANEL AFTER:', await panel.innerText().catch(() => 'none'))
await page.screenshot({ path: `${SHOT}/decide-${who}.png` })
console.log(errs.filter(e => !e.includes('icon') && !e.includes('404 (Not Found)')))
await b.close()
