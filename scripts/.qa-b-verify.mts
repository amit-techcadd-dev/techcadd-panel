import { browser, BASE } from './.qa-b-lib.mts'
const b = await browser(); const p = await (await b.newContext()).newPage()
for (const u of process.argv.slice(2)) {
  const r = await p.goto(BASE + '/verify/receipt/' + u, { waitUntil: 'networkidle' })
  console.log('\n###', u, r?.status(), '\n' + (await p.locator('body').innerText()).replace(/\n{2,}/g, '\n').slice(0, 900))
}
await b.close()
