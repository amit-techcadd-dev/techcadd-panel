import { browser, login, USERS, BASE, SHOT, text } from './.qa-b-lib.mts'
const who = process.argv[2] as keyof typeof USERS
const paths = process.argv.slice(3)
const b = await browser()
const { page, errs } = await login(b, USERS[who])
for (const p of paths) {
  errs.length = 0
  const r = await page.goto(BASE + '/' + p.split('/').filter(Boolean).slice(p.includes(':') ? -1 : 0).join('/'), { waitUntil: 'networkidle' })
  await page.waitForTimeout(800)
  console.log(`\n######## ${who} ${p} -> ${page.url()} status ${r?.status()}`)
  console.log((await text(page)).slice(0, Number(process.env.MAX ?? 3000)))
  const btns = await page.locator('main button:visible, main a:visible').evaluateAll((bs) => [...new Set(bs.map((x) => (x.textContent || x.getAttribute('aria-label') || '').trim()).filter(Boolean))])
  console.log('BUTTONS:', btns.slice(0, 80).join(' | '))
  await page.screenshot({ path: `${SHOT}/${who}${p.replace(/\W+/g, '_')}.png` })
  if (errs.length) console.log('ERRS', errs)
}
await b.close()
