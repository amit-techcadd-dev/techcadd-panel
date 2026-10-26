import { launch, login, U, BASE } from './.qa-c-lib.mts'
const b = await launch()
const { page } = await login(b, U.hr)
const lastToast = async () => { try { await page.locator('.toast').first().waitFor({ timeout: 8000 }); const t = await page.locator('.toast').first().innerText(); await page.locator('.toast').waitFor({ state: 'hidden', timeout: 6000 }).catch(() => {}); return t } catch { return '(no toast)' } }
await page.goto(BASE + '/internships', { waitUntil: 'networkidle' })
await page.getByRole('tab', { name: /All interns/ }).click(); await page.waitForTimeout(1200)
const del = async (n: string) => { const r = page.locator('tbody tr', { hasText: n }).first(); await r.getByRole('button', { name: /Delete/ }).click(); await page.locator('.modal-card').getByRole('button', { name: 'Delete' }).click(); return lastToast() }
console.log('delete B:', await del('RefB QA-C'))
const m = page.locator('.modal-card'); const lab = (l: string) => m.getByLabel(l).first()
await page.getByRole('button', { name: /Add intern/ }).first().click(); await m.waitFor()
await lab('Full name').fill('RefC QA-C'); await lab('Designation / role').fill('Intern')
await lab('Internship from').fill('2026-11-01'); await lab('Internship to').fill('2026-12-31')
await m.getByRole('button', { name: 'Add intern' }).click(); console.log('C:', await lastToast())
await page.waitForTimeout(1000)
console.log('delete C:', await del('RefC QA-C'))
await b.close()
