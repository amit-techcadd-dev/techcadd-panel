import { launch, login, ST, BASE, shot, bodyText, dump, sleep } from './.qa-d-lib.mts'
const b = await launch()
for (const vp of [{ width: 1366, height: 800 }, { width: 390, height: 844 }]) {
  const { page, ctx } = await login(b, ST.email, ST.pw, vp)
  await sleep(1500)
  await shot(page, `st-vp-home-${vp.width}`)
  // check modal footer visible within viewport at 390
  const later = page.getByRole('button', { name: 'Later' })
  if (await later.isVisible().catch(() => false)) {
    const bb = await later.boundingBox(); console.log(vp.width, 'Later button box', bb, 'viewport h', vp.height)
    await page.screenshot({ path: `C:/Users/I9/AppData/Local/Temp/claude/D--Techcadd-prpject-web-app-techcadd-panel/8fbc8165-0939-4dac-b2b7-ca4a914c2ef3/scratchpad/qa-d/st-prompt-viewport-${vp.width}.png` })
    await later.click(); await sleep(500)
  }
  for (const t of ['home', 'course', 'learn', 'fees', 'attendance', 'grades', 'documents', 'interview', 'help', 'trainer', 'account']) {
    await page.goto(`${BASE}/?tab=${t}`, { waitUntil: 'networkidle' }); await sleep(900)
    const l2 = page.getByRole('button', { name: 'Later' }); if (await l2.isVisible().catch(() => false)) { await l2.click(); await sleep(300) }
    const txt = await bodyText(page)
    const sw = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    const bad = /something went wrong|NaN|undefined|\[object Object\]|Invalid Date|null/i.exec(txt)
    console.log(`${vp.width} ${t}${sw > 2 ? ' HSCROLL+' + sw : ''}${bad ? ' BAD:' + txt.slice(Math.max(0, bad.index - 80), bad.index + 40) : ''} :: ${txt.slice(0, vp.width > 400 ? 600 : 120)}`)
    await shot(page, `st-${vp.width}-${t}`)
  }
  await ctx.close()
}
await b.close(); dump()
