import { launch, login, BM, SA, BASE, shot, bodyText, dump, sleep } from './.qa-d-lib.mts'
const cred = process.argv[2] === 'sa' ? SA : BM
const b = await launch()
for (const vp of [{ width: 1440, height: 900 }]) {
const { page, ctx } = await login(b, cred.email, cred.pw, vp)
await page.goto(BASE + '/students', { waitUntil: 'networkidle' })
await page.locator('body').click({ position: { x: 5, y: 300 } }).catch(() => {})
await page.keyboard.press('Control+k'); await sleep(300)
console.log(vp.width, 'focused element after Ctrl K:', await page.evaluate(() => document.activeElement?.getAttribute('aria-label')))
const box = page.getByRole('combobox', { name: 'Search anything' })
console.log('search visible?', await box.isVisible())
for (const q of ['Riya Sharma', 'Sharma Riya', 'riya sharma ', '9800000001', '+91 98000 00001', 'ENQ-DEMO-26-0001']) {
  await box.fill(q).catch(() => {}); await sleep(1500)
  const res = (await page.locator('#global-search-results').innerText().catch(() => '(none)')).replace(/\s+/g, ' ').slice(0, 250)
  console.log(vp.width, JSON.stringify(q), '=>', res)
}
await box.fill('Riya').catch(()=>{}); await sleep(1500)
await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter'); await page.waitForLoadState('networkidle'); await sleep(1500)
console.log('enter ->', page.url(), (await page.locator('.modal-card').innerText().catch(() => 'no modal')).replace(/\s+/g, ' ').slice(0, 200))
await shot(page, `search-enter-${vp.width}`)
await page.goBack(); await sleep(1000); console.log('back ->', page.url())
await ctx.close()
}
await b.close(); dump()
