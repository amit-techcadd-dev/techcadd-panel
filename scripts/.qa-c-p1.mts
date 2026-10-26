import { launch, login, U, shot, BASE, SHOT } from './.qa-c-lib.mts'
import { readFileSync } from 'fs'
const b = await launch()
const { page, ctx, errs } = await login(b, U.printing)
const lastToast = async () => { try { await page.locator('.toast').first().waitFor({ timeout: 10000 }); const t = await page.locator('.toast').first().innerText(); await page.locator('.toast').waitFor({ state: 'hidden', timeout: 6000 }).catch(() => {}); return t } catch { return '(no toast)' } }
await page.goto(BASE + '/print-certificates', { waitUntil: 'networkidle' })
await page.getByRole('button', { name: /Printed ·/ }).click(); await page.waitForTimeout(1500)
console.log('url:', page.url())
const row = page.locator('tbody tr', { hasText: 'Riya Sharma' })
console.log('row:', (await row.innerText()).replace(/[\n\t]+/g, ' | '))
for (const name of [/Course/, /Project/]) {
  const btn = row.getByRole('button', { name })
  if (!(await btn.count())) { console.log('no button', name); continue }
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }).catch(() => null), btn.click()])
  console.log('clicked', String(name), 'download:', dl?.suggestedFilename(), 'toast:', await lastToast())
  if (dl) { const p = SHOT + 'p1-' + dl.suggestedFilename(); await dl.saveAs(p); const buf = readFileSync(p); console.log('  size', buf.length, 'head', buf.subarray(0, 5).toString()) }
}
await page.waitForTimeout(1000)
console.log('row after:', (await row.innerText()).replace(/[\n\t]+/g, ' | '))
const [vp] = await Promise.all([ctx.waitForEvent('page'), row.getByRole('link', { name: 'View' }).click()])
await vp.waitForLoadState('networkidle'); console.log('view url:', vp.url(), (await vp.locator('body').innerText()).replace(/\n+/g, ' | ').slice(0, 400))
await vp.screenshot({ path: SHOT + 'p1-view.png' })
// search
await page.getByPlaceholder(/Name|Search/).last().fill('CERT-DEMO'); await page.keyboard.press('Enter'); await page.waitForTimeout(1500)
console.log('search cert no:', (await page.locator('tbody').innerText()).replace(/[\n\t]+/g, ' | ').slice(0, 200))
await page.getByPlaceholder(/Name|Search/).last().fill('zzzz'); await page.keyboard.press('Enter'); await page.waitForTimeout(1500)
console.log('search none:', (await page.locator('tbody').innerText()).replace(/[\n\t]+/g, ' | ').slice(0, 200))
await page.goBack(); await page.waitForTimeout(1500); console.log('back ->', page.url())
console.log(errs.filter((e) => !e.includes('404')))
await b.close()
