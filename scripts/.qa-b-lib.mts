import { chromium, type Browser, type Page } from 'playwright-core'
export const BASE = 'http://localhost:3300'
export const PW = 'Roles-Check-2026!'
export const SHOT = 'C:/Users/I9/AppData/Local/Temp/claude/D--Techcadd-prpject-web-app-techcadd-panel/8fbc8165-0939-4dac-b2b7-ca4a914c2ef3/scratchpad/qa-b'
export const USERS = { acc: 'role.accountant@roles-check.test', sup: 'role.support@roles-check.test', hd: 'role.helpdesk@roles-check.test', stu: 'riya.demo@techcadd.test', cou: 'role.counselor@roles-check.test' }
export async function browser() { return chromium.launch({ channel: 'chrome', headless: true }) }
export async function login(b: Browser, email: string) {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })
  const page = await ctx.newPage()
  page.setDefaultTimeout(15000)
  const errs: string[] = []
  page.on('pageerror', (e) => errs.push('PAGEERR ' + e.message))
  page.on('console', (m) => { if (m.type() === 'error') errs.push('CONSOLE ' + m.text().slice(0, 300)) })
  page.on('response', (r) => { if (r.status() >= 400) errs.push('HTTP ' + r.status() + ' ' + r.url()) })
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' })
  await page.getByLabel('Email').fill(email)
  await page.locator('input[name="password"]').fill(PW)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL((u) => u.pathname !== '/login', { timeout: 20000 })
  await page.waitForLoadState('networkidle')
  return { ctx, page, errs }
}
export const shot = (p: Page, n: string) => p.screenshot({ path: `${SHOT}/${n}.png`, fullPage: true })
export const text = async (p: Page) => (await p.locator('main').innerText().catch(() => p.locator('body').innerText())).replace(/\n{2,}/g, '\n')
export async function openFees(page: Page, reg: string) {
  await page.goto(BASE + '/fees', { waitUntil: 'networkidle' })
  await page.locator('tr', { hasText: reg }).getByRole('link', { name: /^View fees of / }).click()
  await page.waitForURL(/\/fees\/[\w-]+/); await page.waitForLoadState('networkidle')
  return page.url()
}
export async function tab(page: Page, name: string) {
  await page.getByRole('button', { name, exact: true }).or(page.getByRole('tab', { name, exact: true })).first().click()
  await page.waitForTimeout(700)
}
export const mainText = async (p: Page) => (await p.locator('main').innerText()).replace(/\n{2,}/g, '\n').replace(/[\s\S]*?(FEES \/)/, '$1').replace(/techcadd\nInstitute ERP[\s\S]*/, '')
