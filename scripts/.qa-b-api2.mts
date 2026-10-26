import { browser, login, USERS } from './.qa-b-lib.mts'
const b = await browser()
for (const who of ['sup', 'hd', 'acc'] as const) {
  const { page, ctx } = await login(b, USERS[who])
  const r = await page.evaluate(async () => {
    const fd = new FormData()
    fd.set('registrationId', '98ae92ed-a971-4d7f-842a-647766553219'); fd.set('kind', 'photo'); fd.set('file', new File([new Uint8Array([0x89,0x50,0x4e,0x47])], 'x.png', { type: 'image/png' }))
    const res = await fetch('/api/documents', { method: 'POST', body: fd }); return res.status + ' ' + (await res.text()).slice(0, 300)
  })
  console.log(who, r)
  await ctx.close()
}
await b.close()
