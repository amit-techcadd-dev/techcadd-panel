import { launch, login, U, shot, BASE } from './.qa-c-lib.mts'
const mode = process.argv[2]
const b = await launch()
const { page, errs } = await login(b, U.trainer)
const lastToast = async () => { try { await page.locator('.toast').first().waitFor({ timeout: 8000 }); return await page.locator('.toast').first().innerText() } catch { return '(no toast)' } }
await page.goto(BASE + '/project-help', { waitUntil: 'networkidle' })
const card = () => page.locator('article.ph-card', { hasText: 'QA-C: my flexbox' })
if (mode === 'offer') {
  console.log('page:', (await page.locator('main').innerText()).replace(/\n/g, ' | ').slice(0, 900))
  const c = card()
  await c.getByRole('button', { name: 'I can help' }).click()
  await page.getByPlaceholder(/A short note for the student/).fill('I can help at 5:30 pm in Lab 2')
  await page.getByRole('button', { name: 'Send offer' }).click()
  console.log('offer:', await lastToast())
  await page.waitForTimeout(1000)
  await page.getByRole('tab', { name: /My offers/ }).click(); await page.waitForTimeout(500)
  console.log('mine:', (await page.locator('main').innerText()).replace(/\n/g, ' | ').slice(0, 900))
}
if (mode === 'done') {
  await page.getByRole('tab', { name: /My offers/ }).click(); await page.waitForTimeout(500)
  console.log('mine:', (await page.locator('main').innerText()).replace(/\n/g, ' | ').slice(0, 1200))
  await shot(page, 't6-help-assigned')
  await page.getByRole('button', { name: 'Mark done' }).first().click()
  console.log('done:', await lastToast())
  await page.waitForTimeout(1000)
  console.log('dashboard check');
  await page.goto(BASE + '/dashboard', { waitUntil: 'networkidle' })
  console.log((await page.locator('main').innerText()).replace(/\n/g, ' | ').slice(0, 500))
  await page.goto(BASE + '/leaderboards', { waitUntil: 'networkidle' })
  console.log('leaderboard:', (await page.locator('main table').first().innerText()).replace(/\n/g, ' | '))
}
console.log(errs.filter((e) => !e.includes('404')))
await b.close()
