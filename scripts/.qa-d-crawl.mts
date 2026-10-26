import { launch, login, BM, SA, ST, BASE, shot, bodyText, dump, sleep } from './.qa-d-lib.mts'
const who = process.argv[2] ?? 'bm'
const cred = who === 'sa' ? SA : who === 'st' ? ST : BM
const b = await launch()
let saved: string[] = []
for (const vp of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  const { page } = await login(b, cred.email, cred.pw, vp)
  await page.locator('a.nav-item, header.pt-bar').first().waitFor({ timeout: 20000 }).catch(() => {}); await sleep(1000)
  console.log('landed', page.url(), vp.width)
  await shot(page, `${who}-home-${vp.width}`)
  const links = await page.$$eval('a', (as) => [...new Set(as.map((a) => (a as HTMLAnchorElement).getAttribute('href') || '').filter((h) => h.startsWith('/') && !h.startsWith('//')))])
  if (links.length < 3) links.splice(0, links.length, ...saved); else saved = links
  console.log('links', links.join(' '))
  for (const h of links) {
    if (/logout|signout|\.pdf|download|api\//i.test(h)) continue
    try {
      const r = await page.goto(BASE + h, { waitUntil: 'networkidle', timeout: 30000 })
      const t = await bodyText(page)
      const sw = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
      const bad = /something went wrong|application error|unexpected error|internal server error|NaN|undefined|\[object Object\]|Invalid Date/i.exec(t)
      console.log(`${vp.width} ${h} -> ${r?.status()} ${page.url().replace(BASE, '')}${sw > 2 ? ' HSCROLL+' + sw : ''}${bad ? ' BAD:' + bad[0] + ' …' + t.slice(Math.max(0, bad.index - 80), bad.index + 60) : ''}`)
      if (sw > 2 || bad) await shot(page, `${who}-${vp.width}-${h.replace(/\W+/g, '_')}`)
    } catch (e) { console.log(`${vp.width} ${h} ERR ${(e as Error).message.slice(0, 120)}`) }
  }
  await page.context().close()
}
await b.close(); dump()
