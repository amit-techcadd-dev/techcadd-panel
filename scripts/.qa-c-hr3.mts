import { launch, login, U, shot, BASE } from './.qa-c-lib.mts'
const b = await launch()
const { page, ctx, errs } = await login(b, U.hr)
const lastToast = async () => { try { await page.locator('.toast').first().waitFor({ timeout: 8000 }); const t = await page.locator('.toast').first().innerText(); await page.locator('.toast').waitFor({ state: 'hidden', timeout: 6000 }).catch(() => {}); return t } catch { return '(no toast)' } }
await page.goto(BASE + '/internships', { waitUntil: 'networkidle' })
const row = () => page.locator('tbody tr', { hasText: 'Kavya QA-C' })
// draft letter
const [lp] = await Promise.all([ctx.waitForEvent('page'), row().getByRole('link', { name: 'Selection letter' }).click()])
await lp.waitForLoadState('networkidle')
console.log('draft letter url:', lp.url())
console.log('draft letter:', (await lp.locator('body').innerText()).replace(/\n+/g, ' | ').slice(0, 1800))
await lp.screenshot({ path: (await import('./.qa-c-lib.mts')).SHOT + 'hr3-draft-letter.png', fullPage: true })
console.log('buttons on letter:', await lp.locator('button, a').evaluateAll((e) => e.map((x) => x.textContent?.trim()).filter(Boolean)))
await lp.close()
const issue = row().getByRole('button', { name: 'Issue selection letter' })
console.log('issue visible:', await issue.isVisible())
if (await issue.isVisible()) { await issue.click(); console.log('issue:', await lastToast()) }
await page.waitForTimeout(1000)
console.log('row:', (await row().innerText()).replace(/[\n\t]+/g, ' | '))
console.log(errs.filter((e) => !e.includes('404')))
await b.close()
