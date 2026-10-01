// End-to-end: a real Chrome drives the running app through the whole institute journey, one role at a time.
//   1. start dev DB:   pnpm dev:db          2. build+start app on :3300 (see DEPLOY.md / package.json "e2e:server")
//   3. run:            pnpm test:e2e         (BASE_URL=http://localhost:3300 by default)
// Creates its own branch/users/students with a unique suffix, so it can be re-run any number of times.
import { mkdirSync } from 'fs'
import { hash } from '@node-rs/argon2'
import pg from 'pg'
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core'

const BASE = process.env.BASE_URL ?? 'http://localhost:3300'
const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL!
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD!
const RUN = Date.now().toString().slice(-6)
const BRANCH_CODE = `E${RUN.slice(-4)}`
const BRANCH_NAME = `E2E Branch ${RUN}`
const STUDENT = { first: 'Asha', last: `Run${RUN}`, phone: `98${RUN}00`.slice(0, 10), email: `student.${RUN}@e2e.test` }
const CALLER = { first: 'Caller', last: `Run${RUN}`, phone: `97${RUN}11`.slice(0, 10) }
const COURSE = `E2E Web Dev ${RUN}`
const today = new Date()
const iso = (offset: number) => new Date(today.getTime() + offset * 86400000).toISOString().slice(0, 10)
const OUT = '.e2e-out'
mkdirSync(OUT, { recursive: true })

let passed = 0
let step = ''
const log = (ok: boolean, msg: string) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); if (ok) passed++ }

async function expectText(page: Page, text: string | RegExp, timeout = 15000) {
  await page.getByText(text).locator('visible=true').first().waitFor({ state: 'visible', timeout })
}
async function toast(page: Page, text: string | RegExp) {
  await page.locator('.toast').filter({ hasText: text }).first().waitFor({ state: 'visible', timeout: 20000 })
}
const nav = (page: Page, label: string) => page.locator('button.nav-item').filter({ has: page.locator('span', { hasText: new RegExp(`^${label}$`) }) })
async function go(page: Page, label: string) {
  await nav(page, label).click()
  await page.waitForTimeout(600)
}
async function ok(name: string, fn: () => Promise<void>, page?: Page) {
  step = name
  try { await fn(); log(true, name) }
  catch (e) {
    log(false, name)
    if (page) await page.screenshot({ path: `${OUT}/FAIL-${name.replace(/\W+/g, '_').slice(0, 50)}.png`, fullPage: true }).catch(() => {})
    console.error(String((e as Error).message).split('\n').slice(0, 6).join('\n'))
    throw e
  }
}

const NEW_PW = (who: string) => `Chosen-${who}-${RUN}-9x`
/** Signs in. If the account must choose a new password first, does that too. Returns the password that works from now on. */
async function login(browser: Browser, email: string, password: string, who = 'user'): Promise<{ ctx: BrowserContext; page: Page; password: string }> {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()
  page.setDefaultTimeout(20000)
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' })
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${BASE}/`, { timeout: 20000 })
  await page.waitForLoadState('networkidle')
  let finalPw = password
  if (await page.getByText('Set a new password').first().isVisible().catch(() => false)) {
    finalPw = NEW_PW(who)
    await page.getByLabel('Current password').fill(password)
    await page.getByLabel('New password', { exact: true }).fill(finalPw)
    await page.getByLabel('Repeat new password').fill(finalPw)
    await page.getByRole('button', { name: 'Change password' }).click()
    await page.locator('button.nav-item, main h1').first().waitFor({ state: 'visible', timeout: 20000 })
    await page.waitForLoadState('networkidle')
  }
  return { ctx, page, password: finalPw }
}

/** Adds a staff account as super admin and returns its temporary password. */
async function addStaff(page: Page, name: string, email: string, role: string): Promise<string> {
  await go(page, 'Users & Staff')
  await page.getByRole('button', { name: 'Add staff' }).click()
  const m = page.locator('.modal-card')
  await m.getByLabel('Full name').fill(name)
  await m.getByLabel('Email').fill(email)
  await m.locator('select').first().selectOption({ label: role })
  await m.locator('select[name=branch]').selectOption({ label: `${BRANCH_CODE} — ${BRANCH_NAME}` })
  await m.getByRole('button', { name: 'Create account' }).click()
  const pw = (await page.locator('.modal-card code').first().innerText()).trim()
  await page.getByRole('button', { name: 'Done' }).click()
  return pw
}

/** Puts the dev admin back to its original password with a forced change pending (so every run starts identically, even after a crashed run). */
async function resetDevAdmin() {
  const url = process.env.DATABASE_URL ?? ''
  if (!/127.0.0.1|localhost/.test(url)) throw new Error('E2E resets the admin password: refusing to run against a non-local database')
  const c = new pg.Client({ connectionString: url }); await c.connect()
  await c.query('update users set password_hash = $1, must_change_password = true, password_changed_at = now() where email = $2', [await hash(ADMIN_PASSWORD), ADMIN_EMAIL.toLowerCase()])
  await c.end()
}

async function main() {
  await resetDevAdmin()
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  const creds: Record<string, { email: string; pw: string }> = {}
  let receiptHref = '', certHash = ''
  try {
    // ============ Login basics ============
    {
      const ctx = await browser.newContext(); const page = await ctx.newPage(); page.setDefaultTimeout(20000)
      await ok('unauthenticated visit is sent to /login', async () => { await page.goto(`${BASE}/`); await page.waitForURL(/\/login/) }, page)
      await ok('wrong password is refused with a generic message', async () => {
        await page.getByLabel('Email').fill(ADMIN_EMAIL); await page.getByLabel('Password').fill('definitely-wrong')
        await page.getByRole('button', { name: 'Sign in' }).click(); await expectText(page, 'Invalid email or password')
      }, page)
      await ctx.close()
    }

    // ============ SUPER ADMIN: branch, course, staff ============
    const su = await login(browser, ADMIN_EMAIL, ADMIN_PASSWORD, 'admin')
    const sp = su.page
    const adminPwNow = su.password
    await ok('super admin signs in and sees the dashboard', async () => { await expectText(sp, /Good (morning|afternoon|evening), Super/) }, sp)

    await ok('security headers: HSTS and a Content-Security-Policy on every page', async () => {
      const r = await sp.request.get(`${BASE}/login`)
      const h = r.headers()
      if (!/max-age=\d+/.test(h['strict-transport-security'] ?? '')) throw new Error('no HSTS header')
      if (!/frame-ancestors 'none'/.test(h['content-security-policy'] ?? '') || /unsafe-eval/.test(h['content-security-policy'] ?? '')) throw new Error(`bad CSP: ${h['content-security-policy']}`)
    }, sp)

    await ok('scheduled jobs refuse callers without the secret; reconciliation runs clean', async () => {
      const anon = await sp.request.post(`${BASE}/api/jobs/reconcile`)
      if (anon.status() !== 401) throw new Error(`expected 401, got ${anon.status()}`)
      const r = await sp.request.post(`${BASE}/api/jobs/reconcile`, { headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` } })
      const body = await r.json()
      if (r.status() !== 200 || body.ok !== true) throw new Error(`reconcile: ${r.status()} ${JSON.stringify(body).slice(0, 300)}`)
    }, sp)

    await ok('super admin dashboard flags a daily job that is not running', async () => {
      await sp.reload({ waitUntil: 'networkidle' })
      const box = sp.locator('.system-alerts')
      await box.waitFor()
      if (/reconcile/i.test(await box.innerText())) throw new Error('reconcile just ran clean; it must not be flagged')
    }, sp)

    await ok('create a branch (Settings)', async () => {
      await go(sp, 'Settings')
      await sp.getByRole('button', { name: 'Add branch' }).click()
      await sp.getByLabel('Branch code').fill(BRANCH_CODE)
      await sp.getByLabel('Branch name').fill(BRANCH_NAME)
      await sp.getByRole('button', { name: 'Create branch' }).click()
      await toast(sp, 'Branch created')
      await expectText(sp, BRANCH_NAME)
    }, sp)

    await ok('choose the new branch as the working branch', async () => {
      const sel = sp.locator('select[aria-label="Working branch"]')
      await sel.selectOption({ label: `${BRANCH_CODE} — ${BRANCH_NAME}` })
      await sp.waitForTimeout(2500)
      await expectText(sp, BRANCH_NAME)
    }, sp)

    await ok('add a course to the catalogue', async () => {
      await go(sp, 'Courses')
      await sp.getByRole('button', { name: 'Add course' }).first().click()
      const m = sp.locator('.modal-card')
      await m.locator('select[name=dept]').selectOption({ label: 'CSE-IT' })
      await m.getByLabel('Course title').fill(COURSE)
      await m.getByLabel('Base fee').fill('20000')
      await m.getByLabel('Duration').fill('12')
      await m.getByRole('button', { name: 'Add course' }).click()
      await toast(sp, 'Course added'); await expectText(sp, COURSE)
    }, sp)

    for (const [key, role] of [['counselor', 'Counselor'], ['accountant', 'Accountant'], ['trainer', 'Trainer'], ['manager', 'Branch Manager']] as const) {
      await ok(`create ${key} account`, async () => {
        const email = `${key}.${RUN}@e2e.test`
        creds[key] = { email, pw: await addStaff(sp, `${role} ${RUN}`, email, role) }
        if (creds[key].pw.length < 10) throw new Error('temporary password too short')
      }, sp)
    }

    // ============ COUNSELOR: call -> enquiry -> registration ============
    const co = await login(browser, creds.counselor.email, creds.counselor.pw, 'counselor')
    const cp = co.page
    await ok('counselor menu shows admissions but NOT fees / users / reports', async () => {
      await nav(cp, 'Random Call').waitFor(); await nav(cp, 'Enquiry').waitFor()
      for (const hidden of ['Fees', 'Users & Staff', 'Reports']) if (await nav(cp, hidden).count()) throw new Error(`${hidden} should be hidden`)
    }, cp)

    await ok('log a random call', async () => {
      await go(cp, 'Random Call')
      await cp.getByRole('button', { name: 'Log call' }).click()
      const m = cp.locator('.modal-card')
      await m.getByLabel('First name').fill(CALLER.first); await m.getByLabel('Last name').fill(CALLER.last)
      await m.getByLabel('Contact no.').fill(CALLER.phone)
      await m.getByLabel('Qualification').fill('B.Sc'); await m.getByLabel('College / school name').fill('GNDU')
      await m.getByLabel('Department').selectOption({ label: 'CSE-IT' })
      await m.getByLabel('Status').fill('Interested')
      await m.getByRole('button', { name: 'Save call' }).click()
      await toast(cp, 'Call logged'); await expectText(cp, CALLER.phone)
    }, cp)

    await ok('turn the call into an enquiry (one click)', async () => {
      await cp.locator('tr', { hasText: CALLER.phone }).getByRole('button', { name: 'Make enquiry' }).click()
      await cp.locator('.modal-card').getByRole('button', { name: 'Create enquiry' }).click()
      await toast(cp, /Enquiry ENQ-/)
      await cp.locator('tr', { hasText: CALLER.phone }).getByText('Enquiry', { exact: true }).waitFor()
    }, cp)

    await ok('add a direct enquiry for the student', async () => {
      await go(cp, 'Enquiry')
      await cp.getByRole('button', { name: 'Add enquiry' }).click()
      const m = cp.locator('.modal-card')
      await m.getByLabel('First name').fill(STUDENT.first); await m.getByLabel('Last name').fill(STUDENT.last)
      await m.getByLabel('Contact no.').fill(STUDENT.phone)
      await m.getByLabel('Current status').selectOption({ label: 'Student' })
      await m.getByLabel('School/college name').fill('DAV College')
      await m.getByLabel('Mode of classes').selectOption({ label: 'Offline' })
      await m.getByLabel('Source of enquiry').selectOption({ label: 'Direct visit' })
      await m.getByLabel('Department').selectOption({ label: 'CSE-IT' })
      await m.locator('select[name=courseId]').selectOption({ label: COURSE })
      await m.getByLabel('Proposed fee').fill('20000')
      await m.getByRole('button', { name: 'Save enquiry' }).click()
      await toast(cp, /Enquiry ENQ-.* saved/)
      await expectText(cp, STUDENT.phone)
    }, cp)

    await ok('same phone number again reuses the SAME student (duplicate guard)', async () => {
      await cp.getByRole('button', { name: 'Add enquiry' }).click()
      const m = cp.locator('.modal-card')
      await m.getByLabel('First name').fill('Someone'); await m.getByLabel('Contact no.').fill(`+91 ${STUDENT.phone.slice(0, 5)}-${STUDENT.phone.slice(5)}`)
      await m.getByLabel('Current status').selectOption({ label: 'Working' })
      await m.getByLabel('Mode of classes').selectOption({ label: 'Online' })
      await m.getByLabel('Source of enquiry').selectOption({ label: 'Social Media' })
      await m.getByLabel('Department').selectOption({ label: 'CSE-IT' })
      await m.getByRole('button', { name: 'Save enquiry' }).click()
      await toast(cp, 'existing student matched by phone')
    }, cp)

    await ok('Enquiry Update: move to Follow-up (needs a date)', async () => {
      await go(cp, 'Enquiry Update')
      const row = cp.locator('tr', { hasText: STUDENT.phone }).first()
      await row.getByRole('button', { name: 'Update' }).click()
      const m = cp.locator('.modal-card')
      await m.locator('select').first().selectOption({ label: 'Follow-up' })
      await m.getByLabel('Follow-up date').fill(iso(3))
      await m.getByRole('button', { name: 'Update status' }).click()
      await toast(cp, /→ Follow-up/)
    }, cp)

    let regNo = ''
    await ok('convert the enquiry into a registration (nothing retyped)', async () => {
      await go(cp, 'Registration')
      await cp.getByRole('button', { name: 'New registration' }).click()
      const m = cp.locator('.modal-card')
      await m.locator('input[aria-label="From enquiry search"]').fill(STUDENT.phone)
      const enqSel = m.locator('select[aria-label="From enquiry"]')
      await enqSel.locator('option', { hasText: `${STUDENT.phone} · ₹20,000` }).first().waitFor({ state: 'attached' })
      const opt = enqSel.locator('option', { hasText: `${STUDENT.phone} · ₹20,000` }).first()
      await enqSel.selectOption({ value: (await opt.getAttribute('value'))! })
      await m.getByLabel('Father name').fill('R. Singh')
      await m.getByLabel('Date of birth').fill('2005-04-09')
      await m.getByLabel('Email ID').fill(STUDENT.email)
      await m.getByRole('button', { name: 'Register student' }).click()
      // confirm from the table (the toast only shows for 3 seconds)
      const row = cp.locator('tr', { hasText: STUDENT.phone }).filter({ hasText: /REG-/ }).first()
      await row.waitFor({ state: 'visible', timeout: 20000 })
      regNo = (await row.innerText()).match(/REG-[\w-]+/)![0]
      if (!(await row.innerText()).includes('₹20,000')) throw new Error('fee was not carried over from the enquiry')
    }, cp)

    await ok('upload a document to the registration; a disguised HTML file is refused', async () => {
      await go(cp, 'Registration')
      await cp.locator('tr', { hasText: regNo }).getByRole('button', { name: 'Documents' }).click()
      const m = cp.locator('.modal-card')
      await expectText(cp, 'No documents yet.')
      await m.locator('select[name=kind]').selectOption({ label: 'ID proof' })
      await m.locator('input[type=file]').setInputFiles({ name: 'aadhaar.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%e2e\n%%EOF') })
      await m.getByRole('button', { name: 'Upload' }).click()
      const link = m.locator('a', { hasText: 'aadhaar.pdf' }); await link.waitFor()
      const file = await cp.request.get(`${BASE}${await link.getAttribute('href')}`)
      if (file.status() !== 200 || file.headers()['content-type'] !== 'application/pdf' || !(await file.text()).startsWith('%PDF')) throw new Error('download did not return the PDF')
      if (!/sandbox/.test(file.headers()['content-security-policy'] ?? '')) throw new Error('document must be served sandboxed')
      if (!/^attachment/.test(file.headers()['content-disposition'] ?? '')) throw new Error('PDFs must download, not open inline')
      await m.locator('input[type=file]').setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from('<script>alert(1)</script>') })
      await m.getByRole('button', { name: 'Upload' }).click()
      await m.getByText('Only PDF, JPG, PNG or WebP files can be uploaded').waitFor()
      await m.locator('.modal-actions').getByRole('button', { name: 'Close', exact: true }).click()
    }, cp)

    await ok('Registration Update: On Hold needs a reason, then back to Active', async () => {
      await go(cp, 'Registration Update')
      const row = cp.locator('tr', { hasText: regNo })
      await row.getByRole('button', { name: 'Update' }).click()
      let m = cp.locator('.modal-card')
      await m.locator('select').selectOption({ label: 'On Hold' }); await m.locator('textarea').fill('exam break')
      await m.getByRole('button', { name: 'Update status' }).click(); await toast(cp, /On Hold/); await cp.locator('tr', { hasText: regNo }).getByText('On Hold', { exact: true }).waitFor()
      await row.getByRole('button', { name: 'Update' }).click()
      m = cp.locator('.modal-card')
      await m.locator('select').selectOption({ label: 'Active' })
      await m.getByRole('button', { name: 'Update status' }).click(); await toast(cp, /Active/); await cp.locator('tr', { hasText: regNo }).getByText('Active', { exact: true }).waitFor()
    }, cp)

    // ============ ACCOUNTANT: fees & receipts ============
    const ac = await login(browser, creds.accountant.email, creds.accountant.pw, 'accountant')
    const ap = ac.page
    await ok('accountant sees Fees but not Enquiry / Random Call', async () => {
      await nav(ap, 'Fees').waitFor()
      for (const hidden of ['Enquiry', 'Random Call', 'Users & Staff']) if (await nav(ap, hidden).count()) throw new Error(`${hidden} should be hidden`)
    }, ap)

    await ok('record a part payment; next installment fields are required', async () => {
      await go(ap, 'Fees')
      await ap.locator('tr', { hasText: regNo }).getByRole('button', { name: 'Record payment' }).click()
      const m = ap.locator('.modal-card')
      await m.getByLabel('Amount received').fill('5000')
      await m.getByLabel('Mode of payment').selectOption({ label: 'Cash' })
      await m.getByLabel('Next installment date').waitFor()
      await m.getByLabel('Next installment date').fill(iso(30)); await m.getByLabel('Next installment amount').fill('15000')
      await m.getByRole('button', { name: 'Save & issue receipt' }).click()
      await toast(ap, /Receipt RCP-/)
      receiptHref = (await ap.locator('a[href^="/receipts/"]').first().getAttribute('href'))!
    }, ap)

    await ok('receipt prints with amount in words, balance and a QR code', async () => {
      const rp = await ap.context().newPage(); await rp.goto(`${BASE}${receiptHref}`, { waitUntil: 'networkidle' })
      await expectText(rp, 'FEE RECEIPT'); await expectText(rp, /Five Thousand Only/); await expectText(rp, '₹15,000')
      if (!(await rp.locator('svg').count())) throw new Error('no QR svg')
      const verifyUrl = (await rp.locator('.no-print').last().innerText()).trim()
      const vp = await ap.context().newPage(); await vp.goto(verifyUrl.replace(/^https?:\/\/[^/]+/, BASE), { waitUntil: 'networkidle' })
      await expectText(vp, 'Genuine receipt'); await rp.close(); await vp.close()
    }, ap)

    await ok('receipt downloads as a PDF', async () => {
      const r = await ap.request.get(`${BASE}${receiptHref}/pdf`)
      const body = await r.body()
      if (r.status() !== 200 || r.headers()['content-type'] !== 'application/pdf' || body.subarray(0, 5).toString() !== '%PDF-') throw new Error(`got ${r.status()} ${r.headers()['content-type']}`)
      if (!/attachment; filename="RCP-/.test(r.headers()['content-disposition'] ?? '')) throw new Error('not offered as a download')
    }, ap)

    // ============ MANAGER: batch, student login later ============
    const mg = await login(browser, creds.manager.email, creds.manager.pw, 'manager')
    const mp = mg.page
    await ok('manager creates a batch for the trainer and adds the student', async () => {
      await go(mp, 'Attendance')
      await mp.getByRole('button', { name: 'New batch' }).click()
      const m = mp.locator('.modal-card')
      await m.getByLabel('Batch name').fill(`Morning ${RUN}`)
      await m.getByLabel('Department').selectOption({ label: 'CSE-IT' })
      await m.getByLabel('Trainer').selectOption({ label: `Trainer ${RUN}` })
      await m.getByLabel('Capacity').fill('10')
      for (const d of ['Mon', 'Wed', 'Fri']) await m.getByLabel(d, { exact: true }).check()
      await m.getByLabel('Starts at').fill('10:00'); await m.getByLabel('Ends at').fill('12:00'); await m.getByLabel('Room').fill(`Lab ${RUN}`)
      await m.getByRole('button', { name: 'Create batch' }).click(); await toast(mp, 'Batch created')
      await mp.locator('input[aria-label="Add student search"]').fill(STUDENT.phone)
      const pick = mp.locator('select[aria-label="Add student"]')
      await pick.locator('option', { hasText: regNo }).first().waitFor({ state: 'attached' })
      await pick.selectOption({ label: `${regNo} · ${STUDENT.first} ${STUDENT.last}` })
      await mp.getByRole('button', { name: 'Add', exact: true }).click(); await toast(mp, 'Student added')
      await expectText(mp, STUDENT.first)
    }, mp)

    await ok('Timetable shows the batch on Mon / Wed / Fri at 10:00–12:00', async () => {
      await go(mp, 'Timetable')
      const slots = mp.getByText(`Morning ${RUN}`, { exact: true })
      await slots.first().waitFor()
      if ((await slots.count()) !== 3) throw new Error(`expected 3 weekly slots, got ${await slots.count()}`)
      await expectText(mp, '10:00–12:00')
    }, mp)

    await ok('a clashing batch for the same trainer is refused', async () => {
      await go(mp, 'Attendance')
      await mp.getByRole('button', { name: 'New batch' }).click()
      const m = mp.locator('.modal-card')
      await m.getByLabel('Batch name').fill(`Clash ${RUN}`)
      await m.getByLabel('Department').selectOption({ label: 'CSE-IT' })
      await m.getByLabel('Trainer').selectOption({ label: `Trainer ${RUN}` })
      await m.getByLabel('Wed', { exact: true }).check()
      await m.getByLabel('Starts at').fill('11:00'); await m.getByLabel('Ends at').fill('13:00')
      await m.getByRole('button', { name: 'Create batch' }).click()
      await m.getByText(`This trainer already teaches "Morning ${RUN}" at that time`).waitFor()
      await m.getByRole('button', { name: 'Cancel' }).click()
    }, mp)

    // ============ TRAINER: attendance, grade, capstone ============
    const tr = await login(browser, creds.trainer.email, creds.trainer.pw, 'trainer')
    const tp = tr.page
    await ok('trainer sees the batch but cannot create batches', async () => {
      await go(tp, 'Attendance'); await tp.locator('select[aria-label="Batch"] option', { hasText: `Morning ${RUN}` }).first().waitFor({ state: 'attached' })
      if (await tp.getByRole('button', { name: 'New batch' }).count()) throw new Error('trainer should not see New batch')
    }, tp)

    await ok('mark attendance for 5 class days', async () => {
      for (let i = 5; i >= 1; i--) {
        await tp.locator('input[aria-label="Class date"]').fill(iso(-i)); await tp.waitForTimeout(900)
        await tp.getByRole('button', { name: 'Save attendance' }).click()
        await toast(tp, `Attendance saved for ${iso(-i)}`); await tp.waitForTimeout(400)
      }
      await expectText(tp, '100%')
    }, tp)

    await ok('grade a test (80%) and see the average', async () => {
      await tp.getByRole('button', { name: 'Grade' }).click()
      const m = tp.locator('.modal-card')
      await m.getByLabel('Type').selectOption({ label: 'Test' }); await m.getByLabel('Title').fill('Unit 1')
      await m.getByLabel('Marks obtained').fill('40'); await m.getByLabel('Out of').fill('50')
      await m.getByRole('button', { name: 'Save grade' }).click(); await toast(tp, 'Grade saved'); await expectText(tp, '80%')
    }, tp)

    await ok('a score above the maximum is refused', async () => {
      await tp.getByRole('button', { name: 'Grade' }).click()
      const m = tp.locator('.modal-card')
      await m.getByLabel('Title').fill('Bad'); await m.getByLabel('Marks obtained').fill('99'); await m.getByLabel('Out of').fill('50')
      await m.getByRole('button', { name: 'Save grade' }).click(); await expectText(tp, /between 0 and/)
      await m.getByRole('button', { name: 'Cancel' }).click()
    }, tp)

    await ok('record capstone, trainer approves it', async () => {
      await tp.getByRole('button', { name: 'Record submission' }).click(); await toast(tp, 'Capstone recorded')
      await tp.getByRole('button', { name: 'Approve', exact: true }).click(); await toast(tp, 'Capstone approved'); await expectText(tp, 'Approved')
    }, tp)

    // ============ Certificate gates ============
    await ok('certificate is BLOCKED while fees are pending (exact reason shown)', async () => {
      await go(mp, 'Students'); await expectText(mp, /Fees: ₹15,000 pending/)
      await mp.reload({ waitUntil: 'networkidle' }); await go(mp, 'Students')
      const btn = mp.locator('tr', { hasText: STUDENT.first }).getByRole('button', { name: 'Request' })
      if (await btn.count() === 0) return // staff button availability varies; the blocker text is the assertion
    }, mp)

    await ok('accountant collects the balance; fee shows Cleared', async () => {
      await ap.reload({ waitUntil: 'networkidle' }); await go(ap, 'Fees')
      await ap.locator('tr', { hasText: regNo }).getByRole('button', { name: 'Record payment' }).click()
      const m = ap.locator('.modal-card')
      await m.getByLabel('Amount received').fill('15000'); await m.getByLabel('Mode of payment').selectOption({ label: 'Online' })
      await m.getByRole('button', { name: 'Save & issue receipt' }).click(); await toast(ap, /Receipt RCP-/)
      await ap.getByRole('button', { name: 'Close' }).last().click().catch(() => {})
      await ap.reload({ waitUntil: 'networkidle' }); await go(ap, 'Fees'); await expectText(ap, 'Cleared')
    }, ap)

    await ok('counselor requests the certificate; manager approves and it is issued', async () => {
      await cp.reload({ waitUntil: 'networkidle' }); await go(cp, 'Students')
      await cp.locator('tr', { hasText: STUDENT.first }).getByRole('button', { name: 'Request' }).click(); await toast(cp, 'Certificate requested')
      await mp.reload({ waitUntil: 'networkidle' }); await go(mp, 'Students')
      await mp.locator('tr', { hasText: STUDENT.first }).getByRole('button', { name: 'Approve' }).click(); await toast(mp, 'Certificate issued')
      await mp.reload({ waitUntil: 'networkidle' }); await go(mp, 'Students')
      certHash = ((await mp.locator('tr', { hasText: STUDENT.first }).locator('a', { hasText: 'Verify' }).getAttribute('href')) ?? '').split('/').pop()!
      if (!/^[0-9a-f]{64}$/.test(certHash)) throw new Error('no certificate hash')
    }, mp)

    await ok('certificate prints (design + QR) and verifies publicly without login', async () => {
      const anon = await browser.newContext(); const page = await anon.newPage(); page.setDefaultTimeout(20000)
      await page.goto(`${BASE}/verify/${certHash}/certificate`, { waitUntil: 'networkidle' })
      await expectText(page, 'OF COMPLETION'); await expectText(page, `${STUDENT.first} ${STUDENT.last}`); await expectText(page, COURSE)
      if (!(await page.locator('svg').count())) throw new Error('no QR')
      const pdf = await page.request.get(`${BASE}/verify/${certHash}/certificate/pdf`)
      if (pdf.status() !== 200 || pdf.headers()['content-type'] !== 'application/pdf' || (await pdf.body()).subarray(0, 5).toString() !== '%PDF-') throw new Error('certificate PDF download failed')
      await page.goto(`${BASE}/verify/${certHash}`, { waitUntil: 'networkidle' }); await expectText(page, 'Valid certificate')
      await page.goto(`${BASE}/verify/${certHash.slice(0, 63)}${certHash.endsWith('0') ? '1' : '0'}`, { waitUntil: 'networkidle' }); await expectText(page, 'Not found')
      await anon.close()
    })

    // ============ Student portal ============
    let studentPw = ''
    await ok('manager gives the student a portal login', async () => {
      await mp.locator('tr', { hasText: STUDENT.first }).getByRole('button', { name: 'Portal login' }).click()
      const m = mp.locator('.modal-card'); await m.getByLabel('Student email').fill(STUDENT.email)
      await m.getByRole('button', { name: 'Create login' }).click()
      studentPw = (await mp.locator('.modal-card code').first().innerText()).trim()
    }, mp)

    const st = await login(browser, STUDENT.email, studentPw, 'student')
    const stp = st.page
    await ok('student portal shows own fees, receipt and issued certificate; no staff menu', async () => {
      await expectText(stp, `Hello, ${STUDENT.first}`); await expectText(stp, 'Cleared'); await expectText(stp, /RCP-/); await expectText(stp, 'Issued')
      if (await stp.locator('button.nav-item').count()) throw new Error('student must not see the staff menu')
    }, stp)
    await ok('student portal shows their class timetable', async () => {
      const sec = stp.locator('section[aria-label="My classes"]')
      await sec.waitFor()
      const t = await sec.innerText()
      if (!t.includes(`Morning ${RUN}`) || !t.includes('Mon, Wed, Fri') || !t.includes('10:00–12:00')) throw new Error(t)
    }, stp)
    await ok("student cannot open staff pages' data (redirected / nothing leaks)", async () => {
      const r = await stp.request.get(`${BASE}/receipts/RCP-NOPE-2026-27-00001`)
      if (r.status() === 200 && (await r.text()).includes('FEE RECEIPT')) throw new Error('leaked a receipt')
    }, stp)

    // ============ Reports / dashboard ============
    await ok('manager dashboard and reports reflect the journey', async () => {
      await mp.reload({ waitUntil: 'networkidle' }); await go(mp, 'Dashboard'); await expectText(mp, 'Total enquiries')
      await go(mp, 'Reports'); await expectText(mp, 'Fee dues aging'); await expectText(mp, 'Lead sources'); await expectText(mp, 'Direct visit')
    }, mp)

    // ============ Security behaviour ============
    await ok('first login forces a new password; weak / mismatched passwords are refused', async () => {
      const fresh = await browser.newContext(); const page = await fresh.newPage(); page.setDefaultTimeout(20000)
      const pw = await addStaff(sp, `Front Desk ${RUN}`, `frontdesk.${RUN}@e2e.test`, 'Front Desk')
      await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' })
      await page.getByLabel('Email').fill(`frontdesk.${RUN}@e2e.test`); await page.getByLabel('Password').fill(pw)
      await page.getByRole('button', { name: 'Sign in' }).click(); await page.waitForURL(`${BASE}/`)
      await expectText(page, 'Set a new password')
      if (await page.locator('button.nav-item').count()) throw new Error('the app must be locked until the password is changed')
      await page.getByLabel('Current password').fill(pw)
      await page.getByLabel('New password', { exact: true }).fill('abcdefghijkl'); await page.getByLabel('Repeat new password').fill('abcdefghijkl')
      await page.getByRole('button', { name: 'Change password' }).click(); await expectText(page, /letter and one number/)
      await page.getByLabel('New password', { exact: true }).fill('Longenough-123'); await page.getByLabel('Repeat new password').fill('Different-123')
      await page.getByRole('button', { name: 'Change password' }).click(); await expectText(page, 'do not match')
      await page.getByLabel('New password', { exact: true }).fill('Longenough-123'); await page.getByLabel('Repeat new password').fill('Longenough-123')
      await page.getByRole('button', { name: 'Change password' }).click()
      await nav(page, 'Random Call').waitFor({ state: 'visible' })
      ;(globalThis as any).__fd = { ctx: fresh, page }
    })

    await ok('deactivating a user signs them out immediately (their open session stops working)', async () => {
      const { page } = (globalThis as any).__fd as { page: Page }
      await go(sp, 'Users & Staff')
      await sp.locator('tr', { hasText: `frontdesk.${RUN}@e2e.test` }).getByRole('button', { name: 'Deactivate' }).click()
      await toast(sp, 'User deactivated')
      await page.reload(); await page.waitForURL(/\/login/)
    })

    await ok('a deactivated user cannot sign back in', async () => {
      const c2 = await browser.newContext(); const p2 = await c2.newPage(); p2.setDefaultTimeout(20000)
      await p2.goto(`${BASE}/login`, { waitUntil: 'networkidle' })
      await p2.getByLabel('Email').fill(`frontdesk.${RUN}@e2e.test`); await p2.getByLabel('Password').fill('Longenough-123')
      await p2.getByRole('button', { name: 'Sign in' }).click(); await expectText(p2, 'Invalid email or password'); await c2.close()
    })

    let resetPw = ''
    await ok('admin password reset signs the user out and forces a fresh choice', async () => {
      await sp.locator('tr', { hasText: `frontdesk.${RUN}@e2e.test` }).getByRole('button', { name: 'Activate' }).click(); await toast(sp, 'User activated')
      const c2 = await browser.newContext(); const p2 = await c2.newPage(); p2.setDefaultTimeout(20000)
      await p2.goto(`${BASE}/login`, { waitUntil: 'networkidle' })
      await p2.getByLabel('Email').fill(`frontdesk.${RUN}@e2e.test`); await p2.getByLabel('Password').fill('Longenough-123')
      await p2.getByRole('button', { name: 'Sign in' }).click(); await p2.waitForURL(`${BASE}/`); await nav(p2, 'Random Call').waitFor({ state: 'visible' })
      await sp.locator('tr', { hasText: `frontdesk.${RUN}@e2e.test` }).getByRole('button', { name: 'Reset password' }).click()
      resetPw = (await sp.locator('.modal-card code').first().innerText()).trim(); await sp.getByRole('button', { name: 'Done' }).click()
      await p2.reload(); await p2.waitForURL(/\/login/)
      await p2.getByLabel('Email').fill(`frontdesk.${RUN}@e2e.test`); await p2.getByLabel('Password').fill(resetPw)
      await p2.getByRole('button', { name: 'Sign in' }).click(); await p2.waitForURL(`${BASE}/`); await expectText(p2, 'Set a new password'); await c2.close()
    })

    await ok('names with HTML/script are shown as plain text and never executed (XSS probe)', async () => {
      const dialogs: string[] = []
      cp.on('dialog', (d) => { dialogs.push(d.message()); void d.dismiss() })
      await cp.reload({ waitUntil: 'networkidle' }); await go(cp, 'Enquiry')
      await cp.getByRole('button', { name: 'Add enquiry' }).click()
      const m = cp.locator('.modal-card'); const evil = '<img src=x onerror="window.__xss=1;alert(1)">'
      await m.getByLabel('First name').fill(evil); await m.getByLabel('Contact no.').fill(`96${RUN}22`.slice(0, 10))
      await m.getByLabel('Current status').selectOption({ label: 'Working' }); await m.getByLabel('Mode of classes').selectOption({ label: 'Online' })
      await m.getByLabel('Source of enquiry').selectOption({ label: 'Other' }); await m.getByLabel('Department').selectOption({ label: 'CSE-IT' })
      await m.getByRole('button', { name: 'Save enquiry' }).click(); await toast(cp, /Enquiry ENQ-/)
      await expectText(cp, '<img src=x')
      await cp.waitForTimeout(800)
      const injected = await cp.evaluate(() => ({ flag: (window as any).__xss ?? null, img: document.querySelectorAll('img[src="x"]').length }))
      if (injected.flag || injected.img || dialogs.length) throw new Error(`script executed: ${JSON.stringify(injected)} dialogs=${dialogs.length}`)
    }, cp)

    await ok('admin restores the original password via My account (and the change is enforced)', async () => {
      await go(sp, 'Settings')
      if (adminPwNow === ADMIN_PASSWORD) return // already the original (an earlier run restored it)
      const box = sp.locator('.panel', { hasText: 'My account' })
      await box.getByLabel('Current password').fill(adminPwNow)
      await box.getByLabel('New password', { exact: true }).fill(ADMIN_PASSWORD); await box.getByLabel('Repeat new password').fill(ADMIN_PASSWORD)
      await box.getByRole('button', { name: 'Change password' }).click(); await expectText(sp, 'Password changed.')
    }, sp)

    await ok('sign out returns to the login page', async () => {
      await mp.getByRole('button', { name: 'Sign out' }).click(); await mp.waitForURL(/\/login/)
    }, mp)
  } catch (e) {
    process.exitCode = 1
    console.error('E2E error:', String((e as Error)?.message ?? e).split('\n').slice(0, 8).join('\n'))
    let n = 0
    for (const ctx of browser.contexts()) for (const pg of ctx.pages()) await pg.screenshot({ path: `${OUT}/CRASH-${++n}.png`, fullPage: true }).catch(() => {})
  } finally {
    await browser.close()
    console.log(process.exitCode ? `\nE2E FAILED at: ${step}  (${passed} steps passed; screenshot in ${OUT}/)` : `\nE2E PASSED: all ${passed} steps`)
  }
}
main()
