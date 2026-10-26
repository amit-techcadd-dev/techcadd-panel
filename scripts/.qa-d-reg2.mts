import { launch, login, BM, BASE, shot, bodyText, dump, sleep } from './.qa-d-lib.mts'
const REG = process.argv[2] ?? 'REG-2026-DEMO-0008'
const b = await launch()
const { page } = await login(b, BM.email, BM.pw)
const toast = async () => { await sleep(1500); return (await page.locator('.toast').allInnerTexts().catch(() => [])).join(' | ').replace(/\s+/g, ' ') }
const m = page.locator('.modal-card')
const open = async () => { await page.goto(`${BASE}/registrations?q=${REG}`, { waitUntil: 'networkidle' }); await sleep(800) }
await open()
console.log('rows for', REG, await page.locator('tbody tr').count(), (await page.locator('tbody').innerText()).replace(/\s+/g, ' ').slice(0, 300))
const steps: [string, string][] = [['on_hold', ''], ['on_hold', '   '], ['on_hold', 'QA: student travelling'], ['discontinued', 'QA: stopped coming'], ['active', ''], ]
for (const [to, note] of steps) {
  await open()
  await page.getByRole('button', { name: `Update status of ${REG}` }).click()
  const opts = await m.locator('select').first().locator('option').evaluateAll((o) => o.map((x) => (x as HTMLOptionElement).value))
  console.log('options now', opts.join(','))
  if (!opts.includes(to)) { console.log('cannot go to', to); await m.getByRole('button', { name: 'Cancel' }).click(); continue }
  await m.locator('select').first().selectOption(to)
  await m.locator('textarea[name=note]').fill(note)
  await m.getByRole('button', { name: 'Update status' }).click(); await sleep(1500)
  const v = await m.locator('textarea[name=note]').evaluate((e: HTMLTextAreaElement) => e.validationMessage).catch(() => '')
  console.log(`-> ${to} note=${JSON.stringify(note)} :: toast=${await toast()} | modal=${await m.isVisible() ? (await m.locator('[role=alert]').innerText().catch(() => '')) + ' / validity:' + v : 'closed'}`)
  if (await m.isVisible()) await m.getByRole('button', { name: 'Cancel' }).click()
}
await open()
console.log('final row:', (await page.locator('tbody').innerText()).replace(/\s+/g, ' ').slice(0, 300))
// view popup & history
await page.getByRole('button', { name: `View ${REG}` }).click(); await sleep(1000)
console.log('view:', (await m.innerText()).replace(/\s+/g, ' ').slice(0, 1500))
await shot(page, 'reg-view')
await b.close(); dump()
