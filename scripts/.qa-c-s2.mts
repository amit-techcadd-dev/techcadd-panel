import { launch, login, U, shot, BASE } from './.qa-c-lib.mts'
const mode = process.argv[2]
const b = await launch()
const { page, errs } = await login(b, U.student)
const dismiss = async () => { const l = page.getByRole('button', { name: 'Later' }); await page.waitForTimeout(800); if (await l.isVisible().catch(() => false)) { await l.click(); await page.waitForTimeout(400) } }
await dismiss()
const tabBtn = async (n: string | RegExp) => { await dismiss(); await page.getByRole('button', { name: n }).locator('visible=true').first().click(); await page.waitForTimeout(1200); await dismiss() }
if (mode === 'ask') {
  await tabBtn(/Ask a trainer|Trainer help|trainer/i)
  await page.getByRole('button', { name: 'Ask for help' }).click()
  await page.getByPlaceholder(/e-commerce project/).fill('QA-C: my flexbox layout breaks on mobile')
  await page.getByPlaceholder(/What you have tried/).fill('I tried flex-wrap but the cards overflow. Free after 5 pm.')
  await page.getByRole('button', { name: 'Send to all trainers' }).click()
  await page.waitForTimeout(2500)
  console.log('toast:', await page.locator('.pt-toast').allInnerTexts())
}
if (mode === 'choose') {
  await tabBtn(/Ask a trainer|Trainer help|trainer/i)
  const h = page.locator('.pt-help', { hasText: 'QA-C: my flexbox' })
  console.log('req:', (await h.innerText()).replace(/\n/g, ' | '))
  await h.getByRole('button', { name: 'Choose' }).first().click(); await page.waitForTimeout(2500)
  console.log('after choose:', (await h.innerText()).replace(/\n/g, ' | '), await page.locator('.pt-toast').allInnerTexts())
}
if (mode === 'view') {
  await tabBtn(/Ask a trainer|Trainer help|trainer/i)
  console.log((await page.locator('.pt-help', { hasText: 'QA-C' }).allInnerTexts()).map((t) => t.replace(/\n/g, ' | ')))
  await tabBtn('Syllabus & notes')
  console.log('notes card:', (await page.locator('.pt-card', { hasText: 'Notes from your trainer' }).innerText()).replace(/\n/g, ' | ').slice(0, 600))
  await tabBtn(/Grades|Tests|Marks/i)
  console.log('grades:', (await page.locator('main').innerText()).replace(/\n/g, ' | ').slice(0, 1500))
  await shot(page, 's2-grades')
  await tabBtn('Attendance')
  console.log('attendance:', (await page.locator('main').innerText()).replace(/\n/g, ' | ').slice(0, 1200))
}
console.log(errs.filter((e) => !e.includes('404')))
await b.close()
