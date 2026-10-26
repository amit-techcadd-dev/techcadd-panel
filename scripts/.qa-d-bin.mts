import { launch, login, BM, BASE, shot, bodyText, dump, sleep } from './.qa-d-lib.mts'
const TK = process.argv[2] ?? 'TKT-00222'
const b = await launch()
const { page: bm } = await login(b, BM.email, BM.pw)
await bm.goto(`${BASE}/help-desk`, { waitUntil: 'networkidle' }); await sleep(800)
for (const t of await bm.locator('[role=tab]').all()) { if (/All/.test(await t.innerText())) await t.click() }
await bm.locator('button.hd-item', { hasText: TK }).first().click(); await sleep(1200)
const del = bm.getByRole('button', { name: `Delete Ticket ${TK}` })
console.log('delete button?', await del.count())
await del.click(); await sleep(500)
const m = bm.locator('.modal-card'); console.log('confirm:', (await m.innerText()).replace(/\s+/g, ' '))
await m.getByRole('button', { name: /Delete/ }).last().click(); await sleep(2500)
console.log('after delete toast:', (await bm.locator('.toast').allInnerTexts()).join('|'), '| still listed?', await bm.locator('button.hd-item', { hasText: TK }).count())
await bm.goto(`${BASE}/recycle-bin`, { waitUntil: 'networkidle' }); await sleep(800)
const row = bm.locator('tr, .bin-row, li', { hasText: TK }).first()
console.log('bin row:', (await row.innerText().catch(() => 'NOT FOUND')).replace(/\s+/g, ' '))
console.log('bin header:', (await bm.locator('main').innerText()).replace(/\s+/g, ' ').slice(0, 400))
await shot(bm, 'bm-recycle')
const rb = row.getByRole('button', { name: 'Restore' })
if (await rb.count()) { await rb.click(); await sleep(2500); console.log('restore toast', (await bm.locator('.toast').allInnerTexts()).join('|')) } else console.log('NO restore button for BM')
await bm.goto(`${BASE}/help-desk`, { waitUntil: 'networkidle' }); await sleep(800)
for (const t of await bm.locator('[role=tab]').all()) { if (/All/.test(await t.innerText())) await t.click() }
console.log('ticket back?', await bm.locator('button.hd-item', { hasText: TK }).count())
await b.close(); dump()
