// Every role, in a real (headless) Chrome against a running build: one login per role on the demo branch signs in,
// its menu is exactly what its permissions give, every page in it opens without an error, and every page not in it
// is refused (sent back to the dashboard, or to the portal for a student) — also when its address is typed in.
//   BASE_URL=http://localhost:3300 pnpm exec dotenv -e .env.local -- tsx scripts/roles-check.ts
// LOCAL DATABASE ONLY: it makes (or resets) one login per role on the demo branch (pnpm db:seed:demo), and a portal
// login for the demo student Riya. Start the server with MESSAGES=off.
import { hash } from '@node-rs/argon2'
import pg from 'pg'
import { chromium, type Browser, type Page } from 'playwright-core'
import { MODULES, type ModuleKey } from '../lib/panel/modules'

const BASE = process.env.BASE_URL ?? 'http://localhost:3300'
const PW = 'Roles-Check-2026!'
const STUDENT_EMAIL = 'riya.demo@techcadd.test'
const ERROR_TEXT = /Something went wrong|Application error|Internal Server Error|This page could not be found|Unhandled Runtime Error/i

let failed = 0
const check = (ok: boolean, msg: string) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); if (!ok) failed++ }

type Role = { key: string; name: string; kind: string; permissions: string[] }

/** One login per role on the demo branch, holding that role only; returns the roles and their logins. */
async function setUp(): Promise<{ roles: Role[]; logins: Record<string, string> }> {
  const url = process.env.DATABASE_URL ?? ''
  if (!/127.0.0.1|localhost/.test(url)) throw new Error('roles-check makes logins: refusing to run against a non-local database')
  const c = new pg.Client({ connectionString: url }); await c.connect()
  try {
    const [branch] = (await c.query<{ id: string }>(`select id from branches where code = 'DEMO'`)).rows
    if (!branch) throw new Error('No demo branch: run pnpm db:seed:demo first')
    const roles = (await c.query<Role>('select key, name, kind, permissions from roles order by key')).rows
    const pw = await hash(PW)
    const logins: Record<string, string> = {}
    for (const r of roles) {
      if (r.kind === 'super') { logins[r.key] = process.env.SEED_ADMIN_EMAIL!.toLowerCase(); continue }
      const email = r.kind === 'student' ? STUDENT_EMAIL : `role.${r.key}@roles-check.test`
      const { rows: [u] } = await c.query<{ id: string }>(
        `insert into users (branch_id, name, email, password_hash, must_change_password, is_active, last_login_at, is_student)
         values ($1, $2, $3, $4, false, true, now(), $5)
         on conflict (email, is_student) do update set password_hash = excluded.password_hash, must_change_password = false, is_active = true, deleted_at = null, branch_id = excluded.branch_id
         returning id`, [branch.id, r.kind === 'student' ? 'Riya Sharma' : `Check ${r.name}`, email, pw, r.key === 'student'])
      await c.query('delete from user_roles where user_id = $1', [u.id])
      await c.query('insert into user_roles (user_id, role) values ($1, $2)', [u.id, r.key])
      if (r.kind === 'student') {
        const res = await c.query(`update persons set user_id = $1 where branch_id = $2 and lower(email) = $3 and (user_id is null or user_id = $1)`, [u.id, branch.id, STUDENT_EMAIL])
        if (!res.rowCount) throw new Error('The demo student has no record or another login: run pnpm db:seed:demo')
      }
      logins[r.key] = email
    }
    // the super admin signs in with the seed password, no change pending
    await c.query('update users set password_hash = $1, must_change_password = false where email = $2', [await hash(process.env.SEED_ADMIN_PASSWORD!), logins.super_admin])
    return { roles, logins }
  } finally { await c.end() }
}

/** The pages a role's permissions open (as lib/panel/modules.ts decides). */
function expectedModules(r: Role): Set<ModuleKey> {
  const perms = new Set(r.permissions)
  const ok = (a: string, res: string) => r.kind === 'super' || perms.has(`${res}:${a}`)
  return new Set(MODULES.filter((m) => m.allowed(ok as never)).map((m) => m.key))
}

async function signIn(browser: Browser, email: string, password: string): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()
  page.setDefaultTimeout(45000)
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' })
  await page.getByLabel('Email').fill(email)
  await page.locator('input[name="password"]').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL((u) => u.pathname === '/' || u.pathname === '/dashboard')
  return page
}

/** Opens a page; what happened: where it ended up, the HTTP status, and any error on it. */
async function open(page: Page, path: string, errors: string[]) {
  const before = errors.length
  const res = await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle' }).catch((e) => { errors.push(String(e).slice(0, 120)); return null })
  const body = await page.locator('body').innerText().catch(() => '')
  return { at: new URL(page.url()).pathname, status: res?.status() ?? 0, broken: ERROR_TEXT.test(body) || errors.length > before }
}

async function main() {
  const { roles, logins } = await setUp()
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  const summary: string[] = []
  for (const r of roles) {
    const pw = r.kind === 'super' ? process.env.SEED_ADMIN_PASSWORD! : PW
    let page: Page
    try { page = await signIn(browser, logins[r.key], pw) } catch (e) { check(false, `${r.name}: signs in (${String(e).slice(0, 100)})`); continue }
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message.slice(0, 150)))
    page.on('response', (res) => { if (res.status() >= 500) errors.push(`HTTP ${res.status()} ${new URL(res.url()).pathname}`) })

    if (r.kind === 'student') {
      check(page.url().endsWith('/') && (await page.locator('header.pt-bar').count()) > 0, `${r.name}: signs in to the student portal`)
      let refused = 0
      for (const m of MODULES) { const o = await open(page, m.path, errors); if (o.at === '/' && !o.broken) refused++; else check(false, `${r.name}: ${m.path} must send a student back to the portal (ended at ${o.at}${o.broken ? ', with an error' : ''})`) }
      check(refused === MODULES.length, `${r.name}: all ${MODULES.length} staff pages refused`)
      summary.push(`${r.name.padEnd(20)} portal only · ${refused}/${MODULES.length} staff pages refused`)
      await page.context().close(); continue
    }

    await page.goto(`${BASE}/dashboard`, { waitUntil: 'networkidle' })
    const menu = new Set(await page.evaluate(() => [...document.querySelectorAll('a.nav-item')].map((a) => a.getAttribute('href') ?? '')))
    const shown = new Set(MODULES.filter((m) => menu.has(m.path)).map((m) => m.key))
    const want = expectedModules(r)
    const extra = [...shown].filter((k) => !want.has(k)), missing = [...want].filter((k) => !shown.has(k))
    check(!extra.length && !missing.length, `${r.name}: menu matches its permissions (${shown.size} pages)${extra.length ? ` · shown without permission: ${extra.join(', ')}` : ''}${missing.length ? ` · missing: ${missing.join(', ')}` : ''}`)

    let opened = 0, refused = 0
    const slow: string[] = []
    for (const m of MODULES) {
      const t = Date.now()
      const o = await open(page, m.path, errors)
      const ms = Date.now() - t
      if (shown.has(m.key)) {
        const good = o.at === m.path.split('?')[0] && o.status < 400 && !o.broken
        if (good) opened++; else check(false, `${r.name}: ${m.key} (${m.path}) must open (ended at ${o.at}, HTTP ${o.status}${o.broken ? ', with an error' : ''})`)
        if (ms > 8000) slow.push(`${m.key} ${Math.round(ms / 1000)}s`)
      } else {
        if (o.at === '/dashboard' && !o.broken) refused++; else check(false, `${r.name}: ${m.key} (${m.path}) must be refused (ended at ${o.at}${o.broken ? ', with an error' : ''})`)
      }
    }
    check(opened === shown.size, `${r.name}: every page in the menu opens without an error (${opened}/${shown.size})`)
    check(refused === MODULES.length - shown.size, `${r.name}: every other page is refused when typed in (${refused}/${MODULES.length - shown.size})`)
    if (errors.length) check(false, `${r.name}: errors in the browser: ${[...new Set(errors)].slice(0, 5).join(' | ')}`)
    if (slow.length) console.log(`NOTE  ${r.name}: slow pages: ${slow.join(', ')}`)
    summary.push(`${r.name.padEnd(20)} ${String(shown.size).padStart(2)} pages open · ${String(refused).padStart(2)} refused · ${errors.length ? 'ERRORS' : 'no errors'}`)
    await page.context().close()
  }
  await browser.close()
  console.log('\n' + summary.join('\n'))
  console.log(failed ? `\n${failed} FAILED` : '\nall roles checked')
  process.exitCode = failed ? 1 : 0
}
main().catch((e) => { console.error(e); process.exit(1) })
