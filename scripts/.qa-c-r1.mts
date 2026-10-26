import { launch, login, U, shot, BASE, SHOT } from './.qa-c-lib.mts'
const b = await launch()
const { page, errs } = await login(b, U.trainer)
const lastToast = async () => { try { await page.locator('.toast').first().waitFor({ timeout: 8000 }); const t = await page.locator('.toast').first().innerText(); await page.locator('.toast').waitFor({ state: 'hidden', timeout: 6000 }).catch(() => {}); return t } catch { return '(no toast)' } }
const open = async () => { await page.goto(BASE + '/my-classes', { waitUntil: 'networkidle' }); await page.locator('.tp-batch', { hasText: 'QA-C Evening' }).click(); await page.waitForTimeout(1500) }
const extra = () => page.locator('.tp-today').getByPlaceholder('e.g. revision')
const save = async () => { await page.locator('.tp-today').getByRole('button', { name: 'Save class' }).click(); return lastToast() }
const calDay = async (d: string) => { await page.getByRole('tab', { name: 'Calendar' }).click(); await page.waitForTimeout(1500); const btn = page.locator('.tp-cal button', { has: page.locator('em', { hasText: new RegExp(`^${d}$`) }) }); await btn.click(); await page.waitForTimeout(300); const t = (await page.locator('.tp-cal-day').innerText()).replace(/\n+/g, ' | '); await page.getByRole('tab', { name: "Today's class" }).click(); await page.waitForTimeout(1200); return t }
await open()
// R1: extra text not loaded back
await extra().fill('Revision quiz')
console.log('R1 save with extra:', await save())
console.log('R1 calendar 22:', await calDay('22'))
await open()
console.log('R1 after reopen, extra box shows:', JSON.stringify(await extra().inputValue()))
console.log('R1 save again (only to re-confirm attendance):', await save())
console.log('R1 calendar 22 after re-save:', await calDay('22'))
// R2: carry-over to another date
await extra().fill('Lab practice for today')
await page.locator('.tp-today input[type=date]').fill('2026-10-20'); await page.waitForTimeout(1500)
console.log('R2 extra box on 20 Oct shows:', JSON.stringify(await extra().inputValue()))
await shot(page, 'r1-carryover')
console.log('R2 save 20 Oct:', await save())
console.log('R2 calendar 20:', await calDay('20'))
// R3: locked topic unchecked in Today tab
await open()
const box = page.locator('.tp-today .tp-topics label', { hasText: 'HTML basics and tags' }).locator('input')
console.log('R3 locked topic checked/disabled:', await box.isChecked(), await box.isDisabled())
await box.uncheck()
console.log('R3 save:', await save())
await open()
console.log('R3 after reopen locked topic checked:', await page.locator('.tp-today .tp-topics label', { hasText: 'HTML basics and tags' }).locator('input').isChecked())
// R5 new test with unsupported file
await page.getByRole('tab', { name: 'Tests & marks' }).click(); await page.waitForTimeout(800)
await page.getByRole('button', { name: 'New test' }).click()
const m = page.locator('.modal-card'); await m.waitFor()
await m.locator('input[name=title]').fill('QA-C Unit 3 JS')
await m.locator('input[name=files]').setInputFiles([SHOT + 'files/notes.txt'])
await m.getByRole('button', { name: 'Add test' }).click(); await page.waitForTimeout(3000)
console.log('R5 modal open:', await m.isVisible(), 'toast:', await page.locator('.toast').allInnerTexts(), 'files on test:', await page.locator('.tp-test-file').allInnerTexts())
await shot(page, 'r1-newtest-txt')
console.log(errs.filter((e) => !e.includes('404') && !e.includes('400')))
await b.close()
