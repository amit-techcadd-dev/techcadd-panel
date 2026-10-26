import { launch, login, ST, BASE, dump, sleep } from './.qa-d-lib.mts'
const b = await launch()
const { page } = await login(b, ST.email, ST.pw, { width: 390, height: 844 })
for (const t of ['learn', 'fees', 'attendance']) {
  await page.goto(`${BASE}/?tab=${t}`, { waitUntil: 'networkidle' }); await sleep(800)
  const l2 = page.getByRole('button', { name: 'Later' }); if (await l2.isVisible().catch(() => false)) { await l2.click(); await sleep(300) }
  const r = await page.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1 && e.children.length < 3).slice(0, 4).map((e) => `${e.tagName}.${(e as HTMLElement).className}|${Math.round(e.getBoundingClientRect().right)}|${(e as HTMLElement).innerText?.slice(0, 30)}`))
  console.log(t, r)
}
await b.close(); dump()
