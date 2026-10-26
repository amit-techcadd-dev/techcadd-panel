import { launch, login, U, shot, BASE } from './.qa-c-lib.mts'
const b = await launch()
const { page, errs } = await login(b, U.hr)
const lastToast = async () => { try { await page.locator('.toast').first().waitFor({ timeout: 8000 }); const t = await page.locator('.toast').first().innerText(); await page.locator('.toast').waitFor({ state: 'hidden', timeout: 6000 }).catch(() => {}); return t } catch { return '(no toast)' } }
await page.goto(BASE + '/internships', { waitUntil: 'networkidle' })
const m = page.locator('.modal-card'); const lab = (l: string) => m.getByLabel(l).first()
async function add(name: string) {
  await page.getByRole('button', { name: /Add intern/ }).first().click(); await m.waitFor()
  await lab('Full name').fill(name); await lab('Designation / role').fill('Intern')
  await lab('Internship from').fill('2026-11-01'); await lab('Internship to').fill('2026-12-31')
  await m.getByRole('button', { name: 'Add intern' }).click(); await page.waitForTimeout(2000)
  if (await m.isVisible()) { const e = await m.locator('[role=alert]').allInnerTexts(); await m.getByRole('button', { name: 'Cancel' }).click(); return 'ERROR: ' + e.join(' | ') }
  return lastToast()
}
const mode = process.argv[2]
if (mode === 'setup') {
  console.log('A:', await add('RefA QA-C'))
  console.log('B:', await add('RefB QA-C'))
  await page.getByRole('tab', { name: /All interns/ }).click(); await page.waitForTimeout(1200)
  const r = page.locator('tbody tr', { hasText: 'RefA QA-C' }).first()
  await r.getByRole('button', { name: /Delete/ }).click(); await page.locator('.modal-card').getByRole('button', { name: 'Delete' }).click(); console.log('delete A:', await lastToast())
}
console.log('C:', await add('RefC QA-C'))
await shot(page, 'hr8-ref-collision-' + mode)
console.log(errs.filter((e) => !e.includes('404')))
await b.close()
