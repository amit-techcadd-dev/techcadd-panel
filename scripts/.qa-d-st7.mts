import { launch, login, BASE, SHOTS, shot, bodyText, dump, sleep } from './.qa-d-lib.mts'
import { readFileSync } from 'fs'
const S = JSON.parse(readFileSync(`${SHOTS}/student.json`, 'utf8'))
const b = await launch()
const { page } = await login(b, S.email, S.pw, { width: 390, height: 844 })
const later = async () => { const l = page.getByRole('button', { name: 'Later' }); if (await l.isVisible().catch(() => false)) { await l.click(); await sleep(300) } }
const toast = async () => (await page.locator('.pt-toast').allInnerTexts().catch(() => [])).join('|').replace(/\s+/g, ' ')
// Grades: project
await page.goto(`${BASE}/?tab=grades`, { waitUntil: 'networkidle' }); await sleep(800); await later()
const card = page.locator('.pt-card', { hasText: 'Your project' })
console.log('project card:', (await card.innerText()).replace(/\s+/g, ' ').slice(0, 200))
await card.getByLabel('Project title').fill('  ab ')
console.log('2-char title button disabled?', await card.getByRole('button', { name: /Send to my trainer/ }).isDisabled())
await card.getByLabel('Project title').fill('QA-D Library <b>Manager</b> & "Fees" Tracker')
await card.getByLabel('Tools used').fill('React, Node.js')
await card.getByRole('button', { name: /Send to my trainer/ }).dblclick(); await sleep(2500)
console.log('submitted ->', await toast(), '|', (await card.innerText()).replace(/\s+/g, ' ').slice(0, 200))
// Syllabus
await page.goto(`${BASE}/?tab=learn`, { waitUntil: 'networkidle' }); await sleep(800); await later()
console.log('learn:', (await page.locator('main').innerText().catch(() => bodyText(page))).replace(/\s+/g, ' ').slice(0, 500))
const md = page.getByRole('button', { name: 'Mark done' })
console.log('mark done buttons', await md.count())
if (await md.count()) { await md.first().click(); await sleep(2000); console.log('after tick ->', await toast(), (await page.locator('main').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 300)) }
await shot(page, 'qad-learn')
// Help desk ticket
await page.goto(`${BASE}/?tab=help`, { waitUntil: 'networkidle' }); await sleep(800); await later()
const ask = page.getByRole('button', { name: 'Ask a question' }); if (await ask.isVisible().catch(() => false)) await ask.click()
await page.getByRole('button', { name: 'Fees & receipts' }).click()
await page.getByLabel('Subject').fill('QA-D receipt question')
await page.getByLabel('Your question').fill('Where is my receipt for ₹5,000? ' + 'very long '.repeat(50))
await page.getByRole('button', { name: /Send to the branch/ }).dblclick(); await sleep(3000)
console.log('ticket raised ->', await toast())
console.log('my questions:', (await page.locator('.pt-card', { hasText: 'My questions' }).innerText().catch(() => 'none')).replace(/\s+/g, ' ').slice(0, 300))
await shot(page, 'qad-help')
// Ask a trainer
await page.goto(`${BASE}/?tab=trainer`, { waitUntil: 'networkidle' }); await sleep(800); await later()
console.log('trainer tab:', (await bodyText(page)).slice(0, 300))
await b.close(); dump()
