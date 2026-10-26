import { browser, login, USERS, SHOT, BASE } from './.qa-b-lib.mts'
const b = await browser()
for (const who of ['sup', 'hd', 'acc'] as const) {
  const { page, errs, ctx } = await login(b, USERS[who])
  await page.goto(BASE + '/issue-certificate', { waitUntil: 'networkidle' })
  const row = page.locator('tr', { hasText: 'Riya Sharma' }).first()
  const el = row.getByText('Project certificate', { exact: true }).last()
  console.log(who, 'tag', await el.evaluate((e) => e.tagName + ' ' + (e.closest('a')?.getAttribute('href') ?? '') + ' ' + (e.closest('button') ? 'button' : '')))
  const [popup] = await Promise.all([ctx.waitForEvent('page', { timeout: 4000 }).catch(() => null), el.click()])
  await page.waitForTimeout(1500)
  const p = popup ?? page
  await p.waitForLoadState('networkidle').catch(() => {})
  console.log(who, 'url', p.url(), '\n', (await p.locator('body').innerText()).slice(0, 500).replace(/\n+/g, ' ¦ '))
  const m = page.locator('.modal-card'); if (await m.count()) console.log('MODAL', await m.innerText())
  await p.screenshot({ path: `${SHOT}/projcert-${who}.png` })
  await ctx.close()
}
await b.close()
