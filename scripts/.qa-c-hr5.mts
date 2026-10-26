import { launch, login, U, SHOT, BASE } from './.qa-c-lib.mts'
const b = await launch()
const { page, ctx, errs } = await login(b, U.hr)
await page.goto(BASE + '/internship-complete?tab=all', { waitUntil: 'networkidle' })
await page.getByRole('tab', { name: /All interns/ }).click(); await page.waitForTimeout(1200)
const row = page.locator('tbody tr', { hasText: 'Kavya QA-C' })
for (const name of ['Selection letter', 'Completion']) {
  const [lp] = await Promise.all([ctx.waitForEvent('page'), row.getByRole('link', { name }).click()])
  await lp.waitForLoadState('networkidle')
  const txt = await lp.locator('body').innerText()
  console.log(name, lp.url(), 'pages?', await lp.locator('.letter-page, .page, section').count(), 'missing:', (txt.match(/missing: \w+/g) ?? []).join(','))
  console.log(txt.replace(/\n+/g, ' | ').slice(0, 900))
  await lp.screenshot({ path: SHOT + `hr5-${name.replace(/\W/g, '')}.png`, fullPage: true })
  await lp.emulateMedia({ media: 'print' })
  await lp.pdf?.({ path: SHOT + `hr5-${name.replace(/\W/g, '')}.pdf` }).catch((e: Error) => console.log('pdf err', e.message.slice(0, 100)))
  await lp.close()
}
console.log(errs.filter((e) => !e.includes('404')))
await b.close()
