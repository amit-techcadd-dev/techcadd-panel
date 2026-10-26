import { launch, login, U, shot, BASE } from './.qa-c-lib.mts'
import type { Page } from 'playwright-core'
const b = await launch()
const { page, errs } = await login(b, U.am)
await page.goto(BASE + '/students?tab=batches', { waitUntil: 'networkidle' })
const toast = async () => { try { await page.locator('.toast').first().waitFor({ timeout: 6000 }); return await page.locator('.toast').first().innerText() } catch { return '(no toast)' } }
async function newBatch(p: Page, o: { name: string; dept?: string; course?: string; trainer?: string; days?: string[]; start?: string; end?: string; room?: string; cap?: string; date?: string }) {
  await p.getByRole('button', { name: 'New batch' }).click()
  const m = p.locator('.modal-card'); await m.waitFor()
  await m.locator('input[name=name]').fill(o.name)
  if (o.dept) await m.locator('select').nth(0).selectOption({ label: o.dept })
  if (o.course) await m.locator('select[name=courseId]').selectOption({ label: o.course })
  if (o.trainer) await m.locator('select[name=trainerId]').selectOption({ label: o.trainer })
  for (const d of o.days ?? []) await m.getByLabel(d, { exact: true }).check()
  if (o.start) await m.locator('input[name=startTime]').fill(o.start)
  if (o.end) await m.locator('input[name=endTime]').fill(o.end)
  if (o.room) await m.locator('input[name=room]').fill(o.room)
  if (o.cap) await m.locator('input[name=capacity]').fill(o.cap)
  if (o.date) await m.locator('input[name=startDate]').fill(o.date)
  await m.getByRole('button', { name: 'Create batch' }).click()
  await p.waitForTimeout(2000)
  const open = await m.isVisible()
  const err = open ? (await m.locator('.form-error, .error, [role=alert], .text-red').allInnerTexts().catch(() => [])).join(' | ') : ''
  const validity = open ? await m.locator('input:invalid, select:invalid').evaluateAll((els) => els.map((e) => (e as HTMLInputElement).name + ':' + (e as HTMLInputElement).validationMessage)) : []
  return { open, err, validity, modalText: open ? (await m.innerText()).slice(-300) : '' }
}
const close = async () => { const m = page.locator('.modal-card'); if (await m.isVisible()) await m.getByRole('button', { name: 'Cancel' }).click() }
const mode = process.argv[2]
if (mode === 'validate') {
  console.log('1 one-char name:', await newBatch(page, { name: 'Q', dept: 'CSE-IT' })); await shot(page, 'am2-onechar'); await close()
  console.log('2 days without time:', await newBatch(page, { name: 'QA-C Val', dept: 'CSE-IT', days: ['Mon'] })); await shot(page, 'am2-daysnotime'); await close()
  console.log('3 end before start:', await newBatch(page, { name: 'QA-C Val', dept: 'CSE-IT', days: ['Mon'], start: '18:00', end: '17:00' })); await close()
  console.log('4 capacity 0:', await newBatch(page, { name: 'QA-C Val', dept: 'CSE-IT', cap: '0' })); await close()
}
if (mode === 'create') {
  const r = await newBatch(page, { name: 'QA-C Evening', dept: 'CSE-IT', course: 'Full Stack Web Development', trainer: 'Check Trainer', days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], start: '17:00', end: '18:00', room: 'QA-C Lab', cap: '3', date: '2026-10-01' })
  console.log('create:', r, await toast())
  await page.waitForTimeout(1000)
  console.log('batch select options:', await page.getByLabel('Batch', { exact: true }).locator('option').allInnerTexts())
  await shot(page, 'am2-created')
  console.log('clash trainer:', await newBatch(page, { name: 'QA-C Clash', dept: 'CSE-IT', trainer: 'Check Trainer', days: ['Tue'], start: '17:30', end: '18:30' })); await shot(page, 'am2-clash'); await close()
  console.log('clash room:', await newBatch(page, { name: 'QA-C Clash', dept: 'CSE-IT', days: ['Sat'], start: '16:30', end: '17:01', room: 'qa-c lab' })); await close()
  console.log('touching (18:00-19:00):', await newBatch(page, { name: 'QA-C Next', dept: 'CSE-IT', trainer: 'Check Trainer', days: ['Mon'], start: '18:00', end: '19:00' }), await toast()); await close()
}
console.log(errs.filter((e) => !e.includes('404')))
await b.close()
