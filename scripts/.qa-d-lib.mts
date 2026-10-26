import { readFileSync, mkdirSync } from 'fs'
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core'
export const BASE = 'http://localhost:3300'
export const SHOTS = 'C:/Users/I9/AppData/Local/Temp/claude/D--Techcadd-prpject-web-app-techcadd-panel/8fbc8165-0939-4dac-b2b7-ca4a914c2ef3/scratchpad/qa-d'
mkdirSync(SHOTS, { recursive: true })
const env: Record<string, string> = {}
for (const l of readFileSync('.env.local', 'utf8').split(/\r?\n/)) { const m = /^([A-Z_0-9]+)=(.*)$/.exec(l); if (m) env[m[1]] = m[2].replace(/^"|"$/g, '') }
export const ENV = env
export const BM = { email: 'role.branch_manager@roles-check.test', pw: 'Roles-Check-2026!' }
export const ST = { email: 'riya.demo@techcadd.test', pw: 'Roles-Check-2026!' }
export const SA = { email: env.SEED_ADMIN_EMAIL, pw: env.SEED_ADMIN_PASSWORD }
export const issues: string[] = []
export function watch(page: Page, tag = '') {
  page.on('pageerror', (e) => issues.push(`[pageerror]${tag} ${page.url()} :: ${e.message.slice(0, 300)}`))
  page.on('console', (m) => { if (m.type() === 'error' && !/destination stream closed|favicon/i.test(m.text())) issues.push(`[console]${tag} ${page.url()} :: ${m.text().slice(0, 300)}`) })
  page.on('response', (r) => { if (r.status() >= 500 || (r.status() === 404 && !r.url().includes('_next/data'))) issues.push('[' + r.status() + ']' + tag + ' ' + r.request().method() + ' ' + r.url()) })
}
export async function launch() { return chromium.launch({ channel: 'chrome', headless: true }) }
export async function login(browser: Browser, email: string, pw: string, vp = { width: 1440, height: 900 }): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext({ viewport: vp, acceptDownloads: true })
  const page = await ctx.newPage(); page.setDefaultTimeout(15000); watch(page)
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' })
  await page.getByLabel('Email').fill(email)
  await page.locator('input[name="password"]').fill(pw)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL((u) => u.pathname !== '/login', { timeout: 20000 })
  await page.waitForLoadState('networkidle')
  return { ctx, page }
}
export const shot = (page: Page, name: string) => page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }).catch(() => {})
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
export async function bodyText(page: Page) { return (await page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ') }
export function dump() { console.log('---- ISSUES ----'); for (const i of [...new Set(issues)]) console.log(i); issues.length = 0 }
