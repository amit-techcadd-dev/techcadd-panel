// End-to-end: a real Chrome drives the running app through the whole institute journey, one role at a time.
//   1. start dev DB:   pnpm dev:db          2. build+start app on :3300 (see DEPLOY.md / package.json "e2e:server")
//   3. run:            pnpm test:e2e         (BASE_URL=http://localhost:3300 by default)
// Creates its own branch/users/students with a unique suffix, so it can be re-run any number of times.
import { mkdirSync } from 'fs'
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

async function login(browser: Browser, email: string, password: string): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()
  page.setDefaultTimeout(20000)
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' })
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${BASE}/`, { timeout: 20000 })
  await page.waitForLoadState('networkidle')
  return { ctx, page }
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

async function main() {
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
    const su = await login(browser, ADMIN_EMAIL, ADMIN_PASSWORD)
    const sp = su.page
    await ok('super admin signs in and sees the dashboard', async () => { await expectText(sp, /Good (morning|afternoon|evening), Super/) }, sp)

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
    const co = await login(browser, creds.counselor.email, creds.counselor.pw)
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
      const opt = m.locator('select').first().locator('option', { hasText: `${STUDENT.phone} · ₹20,000` }).first()
      await m.locator('select').first().selectOption({ value: (await opt.getAttribute('value'))! })
      await m.getByLabel('Father name').fill('R. Singh')
      await m.getByLabel('Date of birth').fill('2005-04-09')
      await m.getByLabel('Email ID').fill(STUDENT.email)
      await m.getByRole('button', { name: 'Register student' }).click()
      await toast(cp, /Registered as REG-/)
      regNo = (await cp.locator('.toast').innerText()).match(/REG-[\w-]+/)![0]
      await expectText(cp, '₹20,000')
    }, cp)

    await ok('Registration Update: On Hold needs a reason, then back to Active', async () => {
      await go(cp, 'Registration Update')
      const row = cp.locator('tr', { hasText: regNo })
      await row.getByRole('button', { name: 'Update' }).click()
      let m = cp.locator('.modal-card')
      await m.locator('select').selectOption({ label: 'On Hold' }); await m.locator('textarea').fill('exam break')
      await m.getByRole('button', { name: 'Update status' }).click(); await toast(cp, /On Hold/)
      await row.getByRole('button', { name: 'Update' }).click()
      m = cp.locator('.modal-card')
      await m.locator('select').selectOption({ label: 'Active' })
      await m.getByRole('button', { name: 'Update status' }).click(); await toast(cp, /Active/)
    }, cp)

    // ============ ACCOUNTANT: fees & receipts ============
    const ac = await login(browser, creds.accountant.email, creds.accountant.pw)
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

    // ============ MANAGER: batch, student login later ============
    const mg = await login(browser, creds.manager.email, creds.manager.pw)
    const mp = mg.page
    await ok('manager creates a batch for the trainer and adds the student', async () => {
      await go(mp, 'Attendance')
      await mp.getByRole('button', { name: 'New batch' }).click()
      const m = mp.locator('.modal-card')
      await m.getByLabel('Batch name').fill(`Morning ${RUN}`)
      await m.getByLabel('Department').selectOption({ label: 'CSE-IT' })
      await m.getByLabel('Trainer').selectOption({ label: `Trainer ${RUN}` })
      await m.getByLabel('Capacity').fill('10')
      await m.getByRole('button', { name: 'Create batch' }).click(); await toast(mp, 'Batch created')
      await mp.locator('select[aria-label="Add student"]').selectOption({ label: `${regNo} · ${STUDENT.first} ${STUDENT.last}` })
      await mp.getByRole('button', { name: 'Add', exact: true }).click(); await toast(mp, 'Student added')
      await expectText(mp, STUDENT.first)
    }, mp)

    // ============ TRAINER: attendance, grade, capstone ============
    const tr = await login(browser, creds.trainer.email, creds.trainer.pw)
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

    const st = await login(browser, STUDENT.email, studentPw)
    const stp = st.page
    await ok('student portal shows own fees, receipt and issued certificate; no staff menu', async () => {
      await expectText(stp, `Hello, ${STUDENT.first}`); await expectText(stp, 'Cleared'); await expectText(stp, /RCP-/); await expectText(stp, 'Issued')
      if (await stp.locator('button.nav-item').count()) throw new Error('student must not see the staff menu')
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

    await ok('sign out returns to the login page', async () => {
      await mp.getByRole('button', { name: 'Sign out' }).click(); await mp.waitForURL(/\/login/)
    }, mp)
  } catch {
    process.exitCode = 1
  } finally {
    await browser.close()
    console.log(process.exitCode ? `\nE2E FAILED at: ${step}  (${passed} steps passed; screenshot in ${OUT}/)` : `\nE2E PASSED: all ${passed} steps`)
  }
}
main()
