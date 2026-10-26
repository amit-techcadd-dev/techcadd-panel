import { chromium, type Browser, type Page } from 'playwright-core'
export const BASE = 'http://localhost:3300'
export const PW = 'Roles-Check-2026!'
export const SHOT = 'C:/Users/I9/AppData/Local/Temp/claude/D--Techcadd-prpject-web-app-techcadd-panel/8fbc8165-0939-4dac-b2b7-ca4a914c2ef3/scratchpad/qa-c/'
export const U = { trainer: 'role.trainer@roles-check.test', am: 'role.academic_manager@roles-check.test', hr: 'role.hr@roles-check.test', printing: 'role.printing@roles-check.test', student: 'riya.demo@techcadd.test', demo: 'demo.trainer@techcadd.test' }
export async function launch() { return chromium.launch({ channel: 'chrome', headless: true }) }
export async function login(browser: Browser, email: string, password = PW) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })
  const page = await ctx.newPage()
  page.setDefaultTimeout(15000)
  const errs: string[] = []
  page.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message))
  page.on('console', (m) => { if (m.type() === 'error') errs.push('CONSOLE ' + m.text().slice(0, 300)) })
  page.on('response', (r) => { if (r.status() >= 500) errs.push('HTTP ' + r.status() + ' ' + r.url()) })
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' })
  await page.getByLabel('Email').fill(email)
  await page.locator('input[name="password"]').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL((u) => u.pathname !== '/login', { timeout: 20000 })
  await page.waitForLoadState('networkidle')
  const later = page.getByRole('button', { name: 'Later' })
  if (await later.isVisible().catch(() => false)) await later.click()
  return { ctx, page, errs }
}
export const shot = (p: Page, n: string) => p.screenshot({ path: SHOT + n + '.png', fullPage: true })
export async function mainText(p: Page) { return (await p.locator('main').first().innerText().catch(() => p.locator('body').innerText())).replace(/\n{2,}/g, '\n') }
export async function toasts(p: Page) { return (await p.locator('.toast').allInnerTexts().catch(() => [])).join(' | ') }
