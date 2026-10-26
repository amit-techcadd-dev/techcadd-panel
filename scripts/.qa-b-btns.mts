import { browser, login, USERS, BASE, SHOT } from './.qa-b-lib.mts'
const who = process.argv[2] as 'sup'
const b = await browser()
const { page, errs } = await login(b, USERS[who])
for (const p of process.argv.slice(3)) {
  errs.length = 0
  await page.goto(BASE + '/' + p.split('/').filter(Boolean).slice(p.includes(':') ? -1 : 0).join('/'), { waitUntil: 'networkidle' })
  await page.waitForTimeout(600)
  const btns = await page.locator('main button:visible, main [role=tab]:visible, main input[type=submit]:visible').evaluateAll((bs) => [...new Set(bs.map((x) => ((x as HTMLElement).innerText || x.getAttribute('aria-label') || x.getAttribute('title') || '').trim().replace(/\s+/g, ' ')).filter(Boolean))])
  console.log(`\n## ${p} (${page.url().replace(BASE, '')}) :: ${btns.filter(x => !/^Notifications|^C[ASH]$|^Help &|^My account$/.test(x)).join(' | ')}`)
  await page.screenshot({ path: `${SHOT}/${who}-pg-${p.replace(/\W+/g, '_')}.png` })
  const e = errs.filter(e => !e.includes('icon') && !e.includes('404 (Not Found)')); if (e.length) console.log('ERRS', e)
}
await b.close()
