import { browser, login, USERS, BASE, SHOT, text } from './.qa-b-lib.mts'
const b = await browser()
const who = (process.argv[2] ?? 'acc') as 'acc'
const { page, errs } = await login(b, USERS[who])
await page.goto(BASE + '/fees/' + (process.argv[3] ?? '1444c473-f5e6-42df-bee8-ed07db8a0954'), { waitUntil: 'networkidle' })
for (const tab of ['Payment plan','Change total fees','Discount','Raise a remark','Receipts and history']) {
  const t = page.getByRole('button', { name: tab, exact: true }).or(page.getByRole('tab', { name: tab })).first()
  if (!(await t.count())) { console.log('NO TAB', tab); continue }
  await t.click(); await page.waitForTimeout(1000)
  const body = await page.locator('main').innerText()
  const i = body.indexOf('Receipts and history')
  console.log(`\n===== TAB ${tab}\n` + body.slice(i + 20, i + 2500).replace(/\n{2,}/g,'\n'))
  const inputs = await page.locator('main input:visible, main select:visible, main textarea:visible').evaluateAll((xs) => xs.map((x: any) => `${x.tagName}[name=${x.name}][type=${x.type}] label=${x.labels?.[0]?.textContent?.trim()} val=${x.value}`))
  console.log('INPUTS', inputs.join('\n  '))
  await page.screenshot({ path: `${SHOT}/${who}-feetab-${tab.replace(/\W+/g,'_')}.png`, fullPage: false })
}
console.log(errs)
await b.close()
