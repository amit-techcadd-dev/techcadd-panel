import { launch, login, BM, BASE, shot, bodyText, dump, sleep } from './.qa-d-lib.mts'
import { writeFileSync } from 'fs'
const RUN = Date.now().toString().slice(-5)
const b = await launch()
const { page } = await login(b, BM.email, BM.pw)
const err = async () => (await page.locator('.form-error, .reg-error, [role=alert], .toast').allInnerTexts()).join(' | ').replace(/\s+/g, ' ')
await page.goto(BASE + '/registrations/new', { waitUntil: 'networkidle' })
const next = page.locator('button.button.primary').last()
// step 1: try next with nothing
await next.click(); await sleep(800); console.log('step1 empty ->', await err(), '| invalid:', await page.locator(':invalid').evaluateAll((e) => e.map((x) => (x as HTMLInputElement).name).join(',')))
const sel = async (name: string, idx = 1) => { const s = page.locator(`select[name=${name}]`); const opts = await s.locator('option').allInnerTexts(); await s.selectOption({ index: idx }); return opts[idx] }
await page.locator('select[name=deptId]').selectOption({ label: 'CSE-IT' }).catch(async () => page.locator('select[name=deptId]').selectOption({ index: 1 })); await sleep(500)
const selects = await page.locator('form select').evaluateAll((e) => e.map((x) => (x as HTMLSelectElement).name))
console.log('selects', selects)
for (const s of selects) { if (!s || s === 'deptId' || s === 'courseId') continue; const v = await page.locator(`select[name="${s}"]`).inputValue(); if (!v) { const n = await page.locator(`select[name="${s}"] option`).count(); if (n > 1) await page.locator(`select[name="${s}"]`).selectOption({ index: 1 }); await sleep(300) } }
// prefer Full Stack course
const course = page.locator('select[name=courseId]')
if (await course.count()) { const opts = await course.locator('option').allInnerTexts(); console.log('course opts', opts.slice(0, 8)); const fs = opts.findIndex((o) => /Full Stack/.test(o)); if (fs > 0) await course.selectOption({ index: fs }) }
await sleep(500)
await shot(page, 'reg-step1')
await next.click(); await sleep(1000); console.log('step1 ->', await err(), '| heading', (await page.locator('[aria-current=step]').innerText().catch(() => '')).replace(/\s+/g, ' '))
// step 2
await page.locator('input[name=firstName]').fill('QaD')
await page.locator('input[name=lastName]').fill('Tester' + RUN)
await page.locator('input[name=fatherName]').fill('QaD Father')
await page.locator('input[name=dob]').fill('2002-05-14').catch(async () => console.log('dob fill failed'))
await page.locator('select[name=gender]').selectOption('female')
await page.locator('input[name=email]').fill(`qad.${RUN}@qa-d.test`)
const occ = page.locator('select[name=occTypeId]'); if (await occ.count()) await occ.selectOption({ index: 1 })
await page.locator('input[name=qualification]').fill('12th pass')
await page.locator('input[name=college]').fill('QA College')
await page.locator('textarea[name=address]').fill('House 1, QA Street, Mohali 160055')
await next.click(); await sleep(1000); console.log('step2 ->', await err(), '| invalid:', await page.locator(':invalid').evaluateAll((e) => e.map((x) => (x as HTMLInputElement).name).join(',')), '| step', (await page.locator('[aria-current=step]').innerText().catch(() => '')).replace(/\s+/g, ' '))
await shot(page, 'reg-step2')
await page.locator('input[name=phone]').fill(`97${RUN}123`.slice(0, 10))
await page.locator('input[name=guardianPhone]').fill('9876543210')
await next.click(); await sleep(1000); console.log('step3 ->', await err(), '| invalid:', await page.locator(':invalid').evaluateAll((e) => e.map((x) => (x as HTMLInputElement).name).join(',')))
await next.click(); await sleep(1000); console.log('step4 photo skip ->', await err())
await shot(page, 'reg-review')
await next.dblclick(); await sleep(4000)
console.log('register ->', await err(), '\n', (await page.locator('main').innerText()).replace(/\s+/g, ' ').slice(0, 600))
await shot(page, 'reg-done')
writeFileSync('C:/Users/I9/AppData/Local/Temp/claude/D--Techcadd-prpject-web-app-techcadd-panel/8fbc8165-0939-4dac-b2b7-ca4a914c2ef3/scratchpad/qa-d/student.json', JSON.stringify({ name: 'QaD Tester' + RUN, email: `qad.${RUN}@qa-d.test` }))
await b.close(); dump()
