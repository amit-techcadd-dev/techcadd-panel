import { browser, login, USERS, BASE } from './.qa-b-lib.mts'
const b = await browser()
for (const who of ['sup', 'hd', 'acc'] as const) {
  const { page, ctx } = await login(b, USERS[who])
  const r = await page.evaluate(async () => {
    const fd = new FormData()
    fd.set('registrationId', '98ae92ed-a971-4d7f-842a-647766553219'); fd.set('amount', '100'); fd.set('modeId', '23c561ab-d164-4e6f-b85c-79e7ce63d8a4'); fd.set('paidOn', new Date().toISOString().slice(0, 10))
    const res = await fetch('/api/payments', { method: 'POST', body: fd }); return res.status + ' ' + (await res.text()).slice(0, 300)
  })
  console.log(who, r)
  await ctx.close()
}
await b.close()
