import { browser, login, USERS, BASE, SHOT } from './.qa-b-lib.mts'
const who = (process.argv[2] ?? 'sup') as 'sup'
const b = await browser()
const { page, errs } = await login(b, USERS[who])
const dump = async (label: string) => {
  const m = page.locator('.modal-card').last()
  const scope = (await m.count()) ? m : page.locator('main')
  const btns = await scope.locator('button:visible, a:visible, [role=tab]:visible').evaluateAll((bs) => [...new Set(bs.map((x) => ((x as HTMLElement).innerText || x.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ')).filter(Boolean))])
  const inputs = await scope.locator('input:visible, select:visible, textarea:visible').evaluateAll((xs) => xs.map((x: any) => `${x.name || x.type}${x.disabled ? '(disabled)' : ''}${x.readOnly ? '(ro)' : ''}`))
  console.log(`\n## ${label} [${page.url().replace(BASE, '')}] modal=${await m.count()}\nBTN: ${btns.join(' | ')}\nINP: ${inputs.join(', ')}`)
  await page.screenshot({ path: `${SHOT}/${who}-${label.replace(/\W+/g, '_')}.png` })
}

















const fid = await (async () => { await page.goto(BASE + '/fees', { waitUntil: 'networkidle' }); await page.locator('tr', { hasText: 'REG-2026-DEMO-0007' }).getByRole('link', { name: /^View fees of / }).click(); await page.waitForURL(/\/fees\/[\w-]+/); await page.waitForLoadState('networkidle') })()
await dump('fee detail'); for (const t of ['Overview','Receipts and history']) { await page.getByRole('button', { name: t, exact: true }).click().catch(()=>{}); await page.waitForTimeout(700); await dump('fee tab ' + t) }
console.log(errs.filter(e => !e.includes('icon') && !e.includes('404 (Not Found)')))
await b.close()
