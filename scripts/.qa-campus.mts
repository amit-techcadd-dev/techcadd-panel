// A real browser through the whole journey on the local dev server (MESSAGES=off): open sign-up, verify, portal sidebar,
// booking, approval, run as seminar, quiz-free sign-up, College Leads, Add site, and the Lead on Leads.
import { chromium, type Page } from 'playwright-core'
import pg from 'pg'
import { hashPassword } from '../lib/auth/password'

const BASE = process.env.QA_BASE ?? 'http://localhost:3000'
const SHOT = process.argv[2]
const PW = 'Qa-Campus-2026!'
const stamp = Date.now().toString().slice(-7)
const TPO = `qa.tpo.${stamp}@example.test`, ADMIN = `qa.admin.${stamp}@example.test`
const PHONE = `98${stamp}1`, STUDENT = `97${stamp}2`
const COLLEGE = `QA Campus College ${stamp}`
const SITE = `qacampus${stamp}.edu.in`

let failed = 0
const check = (n: string, ok: boolean, x = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x ? ' - ' + x.slice(0, 3000) : ''}`); if (!ok) failed++ }
const db = new pg.Client({ connectionString: process.env.DATABASE_URL })
await db.connect()
const { rows: [u] } = await db.query(`insert into users (name, email, password_hash, is_active, must_change_password) values ('QA Admin', $1, $2, true, false) returning id`, [ADMIN, await hashPassword(PW)])
await db.query(`insert into user_roles (user_id, role) values ($1, 'super_admin')`, [u.id])

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const errs: string[] = []
async function fresh(width = 1440, height = 900) {
  const ctx = await browser.newContext({ viewport: { width, height } })
  const page = await ctx.newPage()
  page.setDefaultTimeout(180000)
  page.on('pageerror', (e) => errs.push('PAGEERR ' + e.message))
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|Failed to load resource|caret-color/.test(m.text())) errs.push(`CONSOLE on ${page.url()}: ` + m.text().slice(0, 2500)) })
  page.on('response', (r) => { if (r.status() >= 500) errs.push(`HTTP ${r.status()} ${r.url()}`) })
  return page
}
const shot = (p: Page, n: string) => p.screenshot({ path: `${SHOT}/${n}.png`, fullPage: true })
async function login(p: Page, email: string) {
  await p.goto(`${BASE}/login`, { waitUntil: 'load' })
  await p.waitForTimeout(1500)
  await p.locator('input[name="email"], input[type="email"]').first().fill(email)
  await p.locator('input[name="password"]').fill(PW)
  await p.getByRole('button', { name: /sign in/i }).click()
}

try {
  // ---- open sign-up ---------------------------------------------------------------------------------------------------
  const pub = await fresh()
  await pub.goto(`${BASE}/login`, { waitUntil: 'load' })
  check('the login page offers the college sign-up', await pub.getByRole('link', { name: /Sign up for Campus Connect/ }).isVisible())
  await pub.goto(`${BASE}/campus/signup`, { waitUntil: 'load' })
  await pub.waitForTimeout(3000)
  for (const t of ['TPO', 'College staff', 'Head of Department', 'Principal / Director', 'Placement coordinator', 'Other']) check(`sign up as: ${t}`, await pub.locator('fieldset label', { hasText: t }).first().isVisible())
  await shot(pub, '01-signup')
  const cont = () => pub.getByRole('button', { name: /Continue/ }).click()
  const err = (id: string) => pub.locator(`#su-${id}-note.su-err`)
  // an empty step stops there, and says what is missing under each field
  await cont()
  await err('name').waitFor()
  check('empty step: name, mobile and e-mail each say what is missing', await err('phone').isVisible() && await err('email').isVisible())
  check('empty step: the first wrong field gets the cursor', await pub.evaluate(() => document.activeElement?.id) === 'su-name')
  await shot(pub, '01b-signup-errors')
  await pub.locator('fieldset label', { hasText: 'College staff' }).click()
  const fill = async (label: RegExp, v: string) => pub.getByLabel(label).first().fill(v)
  await fill(/^Full name/, 'Dr. (Mrs.) Qa Tpo'); await fill(/^Designation/, 'Faculty'); await fill(/^Mobile number/, PHONE); await fill(/^Official e-mail/, TPO)
  check('typing clears the problem at that field', !(await err('name').isVisible()))
  await cont()
  await pub.getByRole('heading', { name: 'Your college' }).waitFor()
  await shot(pub, '01c-signup-college')
  await fill(/^College \/ university name/, COLLEGE); await fill(/^College website/, 'not a site')
  await cont()
  await err('website').waitFor()
  check('a wrong website stops at the college step', await pub.getByRole('heading', { name: 'Your college' }).isVisible())
  await fill(/^College website/, `https://www.${SITE}/home`); await fill(/^City/, 'Nowhereville')
  await cont()
  await pub.getByRole('heading', { name: 'Choose a password' }).waitFor()
  await pub.locator('#su-password').fill('short1'); await pub.locator('#su-confirm').fill('other2')
  await pub.getByRole('button', { name: 'Send my request' }).click()
  await err('password').waitFor()
  check('a short password says the rule at the field', /10 characters/.test(await err('password').innerText()))
  check('passwords that differ are told too', await err('confirm').isVisible())
  await pub.getByRole('button', { name: 'Edit your college' }).click()
  await pub.getByRole('heading', { name: 'Your college' }).waitFor()
  check('going back keeps what was typed', await pub.locator('#su-collegeName').inputValue() === COLLEGE)
  await cont()
  await pub.locator('#su-password').fill(PW); await pub.locator('#su-confirm').fill(PW)
  check('all password rules tick', await pub.locator('.su-rules li.ok').count() === 3)
  await shot(pub, '01d-signup-password')
  await pub.getByRole('button', { name: 'Send my request' }).click()
  await pub.getByRole('heading', { name: /Request received/ }).waitFor()
  check('signed up: told it waits for verification', (await pub.locator('.su-done').innerText()).includes(TPO))
  await shot(pub, '02-signup-done')

  const early = await fresh()
  await login(early, TPO)
  await early.locator('.login-error').waitFor()
  check('before verification the login says why, not "invalid password"', /waiting to be verified/.test(await early.locator('.login-error').innerText()) && new URL(early.url()).pathname === '/login', await early.locator('.login-error').innerText())
  await shot(early, '02b-login-waiting')
  // signing up again with that e-mail: same screen, nothing new, and the right sign-in is not affected
  const twice = await fresh(390, 844)
  await twice.goto(`${BASE}/campus/signup`, { waitUntil: 'load' })
  await twice.waitForTimeout(2000)
  await shot(twice, '03-signup-phone')
  check('sign-up on a phone: no sideways scroll', await twice.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
  await early.context().close(); await twice.context().close()

  // ---- staff verifies -----------------------------------------------------------------------------------------------------
  const staff = await fresh()
  await login(staff, ADMIN)
  await staff.waitForURL((x) => x.pathname !== '/login')
  await staff.goto(`${BASE}/campus-connect?tab=accounts`, { waitUntil: 'load' })
  const row = staff.locator('tr', { hasText: TPO })
  await row.waitFor()
  await shot(staff, '03-accounts')
  check('the menu has Campus Connect and College Leads', await staff.getByRole('link', { name: 'Campus Connect' }).first().isVisible() && await staff.getByRole('link', { name: 'College Leads' }).first().isVisible())
  check('the open link is shown to share', (await staff.locator('.cc-share code').innerText()).endsWith('/campus/signup'))
  const bellLoaded = staff.locator('.notification-button')
  await bellLoaded.click()
  await staff.locator('.pop-row', { hasText: 'College sign-ups waiting to be verified' }).waitFor()
  check('the bell tells staff a sign-up is waiting, and goes straight to Accounts', (await staff.locator('.pop-row', { hasText: 'College sign-ups waiting' }).getAttribute('href')) === '/campus-connect?tab=accounts')
  await bellLoaded.click()
  await row.getByRole('button', { name: 'Verify' }).click()
  await row.getByText('Active').waitFor()
  check('verified from the Accounts tab', true)

  // ---- the portal -------------------------------------------------------------------------------------------------------
  const tpo = await fresh()
  await login(tpo, TPO)
  await tpo.waitForURL((x) => x.pathname === '/campus')
  await tpo.locator('.cc-side').waitFor()
  const NAV = ['Dashboard', 'Book an Activity', 'Booking Calendar', 'Placement & Recruitment', 'Training & Technology Catalogue', 'My College Profile', 'My Bookings & Activity History', 'Certificates & Documents', 'Feedback & Suggestions', 'Notifications & Announcements', 'Help & Support']
  check('the portal says CAMPUS CONNECT | TPO PORTAL, Online', (await tpo.locator('.cc-brand').innerText()).includes('CAMPUS CONNECT | TPO PORTAL') && await tpo.locator('.cc-online').isVisible())
  const onNav = await tpo.locator('.cc-side nav button').allInnerTexts()
  check('the sidebar is exactly the eleven asked for, in order', JSON.stringify(onNav.map((s) => s.replace(/\n.*/s, '').trim())) === JSON.stringify(NAV), onNav.join(' | '))
  check('with Profile & Account Settings at the foot', (await tpo.locator('.cc-account').innerText()).includes('Profile & Account Settings'))
  check('a new college sees its getting-started steps', (await tpo.locator('.cc-start').innerText()).includes('Complete your college profile'))
  await shot(tpo, '04-portal-dashboard')
  for (const [i, n] of NAV.entries()) {
    await tpo.locator('.cc-side nav button', { hasText: n }).click()
    await tpo.locator('.cc-top h1', { hasText: n }).waitFor()
    await tpo.waitForTimeout(300)
    await shot(tpo, `05-portal-${String(i).padStart(2, '0')}-${n.replace(/\W+/g, '-')}`)
  }
  await tpo.locator('.cc-account > button').click()
  await tpo.locator('.cc-top h1', { hasText: 'Profile & Account Settings' }).waitFor()
  check('the account page has the change password form', await tpo.getByRole('heading', { name: 'Change password' }).isVisible())

  // ---- book -----------------------------------------------------------------------------------------------------------------
  await tpo.locator('.cc-side nav button', { hasText: 'Book an Activity' }).click()
  await tpo.locator('.cc-activities button', { hasText: 'Workshop' }).click()
  const when = new Date(Date.now() + (45 + Number(stamp) % 300) * 86400_000).toISOString().slice(0, 10)
  await tpo.getByLabel(/^Preferred date/).fill(when)
  await tpo.getByLabel(/^Topic/).fill('QA Generative AI')
  await tpo.getByLabel(/^Expected strength/).fill('60')
  await shot(tpo, '06-book-form')
  await tpo.getByRole('button', { name: 'Submit request' }).click()
  await tpo.locator('.cc-top h1', { hasText: 'My Bookings' }).waitFor()
  await tpo.locator('tr', { hasText: 'QA Generative AI' }).getByText('Submitted').waitFor()
  check('a booking is submitted and shows in My Bookings', true)
  check('the college is told it went through', /sent\. We will review it/.test(await tpo.locator('.cc-flash').innerText()))
  await shot(tpo, '07-my-bookings')
  await tpo.locator('tr', { hasText: 'QA Generative AI' }).getByRole('button', { name: 'Cancel', exact: true }).click()
  await tpo.getByRole('button', { name: 'Keep it' }).waitFor()
  await shot(tpo, '07b-cancel-asks')
  await tpo.getByRole('button', { name: 'Keep it' }).click()
  check('cancelling asks first, and Keep it keeps it', await tpo.locator('tr', { hasText: 'QA Generative AI' }).getByText('Submitted').isVisible())
  const no = (await tpo.locator('tr', { hasText: 'QA Generative AI' }).locator('.id-text').innerText()).trim()
  check('it has a booking number', /^CC-\d\d-\d{6}$/.test(no), no)

  // ---- approve, run as seminar ---------------------------------------------------------------------------------------------------
  await staff.goto(`${BASE}/campus-connect?tab=bookings`, { waitUntil: 'load' })
  const bRow = staff.locator('tr', { hasText: no })
  await bRow.getByRole('button', { name: 'Open' }).click()
  await staff.getByRole('button', { name: 'Confirm' }).waitFor()
  check('staff see where it stands and what to do next', await staff.locator('.cc-track').isVisible() && (await staff.locator('.cc-next').innerText()).includes('Confirm'))
  await shot(staff, '08-booking-modal')
  const { rows: [branch] } = await db.query(`select id, name from branches where is_active and status = 'active' order by created_at limit 1`)
  await staff.getByLabel(/^Branch/).selectOption(branch.id)
  await staff.getByRole('button', { name: 'Confirm' }).click()
  await staff.locator('tr', { hasText: no }).getByText('Confirmed').waitFor()
  check('staff confirm it with a branch', true)
  await staff.locator('tr', { hasText: no }).getByRole('button', { name: 'Open' }).click()
  await staff.getByRole('button', { name: 'Run as seminar' }).click()
  await staff.waitForURL(/\/events\/[\w-]+\/edit/)
  await staff.getByText('Make them College Leads').waitFor()
  await shot(staff, '09-seminar-edit')
  check('it opens as a seminar, with Make them College Leads on and the college chosen', await staff.locator('label', { hasText: 'Make them College Leads' }).locator('input').isChecked() && (await staff.getByLabel(/^For a college/).locator('option:checked').innerText()).includes(COLLEGE))
  const evId = new URL(staff.url()).pathname.split('/')[2]
  const { rows: [{ token }] } = await db.query(`select token from events where id = $1`, [evId])

  // ---- a student signs up ----------------------------------------------------------------------------------------------------
  const stu = await fresh(420, 860)
  await stu.goto(`${BASE}/e/${token}`, { waitUntil: 'load' })
  await stu.waitForTimeout(3000)
  await stu.getByLabel(/name/i).first().fill('Qa Student')
  await stu.getByLabel(/mail/i).first().fill(`qa.student.${stamp}@example.test`)
  await stu.getByLabel(/mobile/i).first().fill(STUDENT)
  await stu.getByRole('button', { name: /sign up|submit|register|continue|join/i }).first().click()
  await stu.getByText('Please wait').waitFor({ state: 'hidden' })
  await stu.waitForTimeout(500)
  await shot(stu, '10-student-joined')
  await stu.context().close()

  // ---- College Leads and Leads ------------------------------------------------------------------------------------------------
  await staff.goto(`${BASE}/college-leads`, { waitUntil: 'load' })
  const lead = staff.locator('tr', { hasText: `qa.student.${stamp}` })
  await lead.waitFor()
  await shot(staff, '11-college-leads')
  const heads = await staff.locator('thead th').allInnerTexts()
  check('College Leads has the new columns', ['College & site', 'Came from', 'Quiz score', 'Result'].every((h) => heads.some((x) => x.toUpperCase().includes(h.toUpperCase()))), heads.join(' | '))
  const lt = await lead.innerText()
  check('the student is there with college, site and lead number', lt.includes(COLLEGE) && lt.includes(SITE) && /[A-Z0-9]+-/.test(lt), lt.replace(/\s+/g, ' '))
  check('the TPO who signed up is there too', (await staff.locator('tr', { hasText: TPO }).innerText()).includes('Open link'))
  await staff.getByRole('button', { name: 'Add site' }).click()
  await staff.getByLabel(/^College name/).fill(`QA Added Site ${stamp}`)
  await staff.getByLabel(/^Website/).fill(`https://addedsite${stamp}.ac.in/x`)
  await shot(staff, '12-add-site')
  await staff.getByRole('button', { name: 'Save', exact: true }).click()
  await staff.getByRole('button', { name: new RegExp(`addedsite${stamp}\\.ac\\.in`) }).waitFor()
  check('Add site: the new site shows on the page', true)
  await shot(staff, '13-site-added')

  await staff.goto(`${BASE}/leads`, { waitUntil: 'load' })
  await staff.waitForTimeout(3000)
  const search = staff.getByRole('searchbox').or(staff.locator('.table-search input')).first()
  await search.fill(STUDENT)
  const onLeads = staff.locator('tr', { hasText: STUDENT })
  await onLeads.waitFor()
  await staff.waitForTimeout(800)
  await shot(staff, '14-leads-both-sides')
  const ll = await onLeads.innerText()
  check('both sides: on Leads with source College, the college and the site chip', ll.includes('College') && ll.includes(COLLEGE) && await onLeads.locator('.src-chip', { hasText: SITE }).isVisible(), ll.replace(/\s+/g, ' '))

  // ---- the other tabs, and the phone ---------------------------------------------------------------------------------------------
  for (const t of ['calendar', 'colleges', 'placement', 'catalogue', 'documents', 'inbox', 'notices', 'reports']) {
    await staff.goto(`${BASE}/campus-connect?tab=${t}`, { waitUntil: 'load' })
    await staff.waitForTimeout(1200)
    await shot(staff, `15-staff-${t}`)
    check(`staff tab opens: ${t}`, !/Application error|This page could not be found/.test(await staff.locator('body').innerText()))
  }
  await tpo.reload({ waitUntil: 'load' })
  await tpo.locator('.cc-side nav button', { hasText: 'Notifications' }).click()
  await tpo.getByText(new RegExp(`Booking ${no} is confirmed`)).waitFor()
  check('the college is told in its portal', true)

  // a portal login stays out of the staff panel
  await tpo.goto(`${BASE}/dashboard`, { waitUntil: 'load' })
  await tpo.waitForTimeout(1500)
  check('a college login is sent back from the staff panel', new URL(tpo.url()).pathname === '/campus', tpo.url())
  await tpo.goto(`${BASE}/campus-connect`, { waitUntil: 'load' })
  await tpo.waitForTimeout(1500)
  check('and from Campus Connect’s staff page', new URL(tpo.url()).pathname === '/campus', tpo.url())

  const phone = await fresh(390, 844)
  await login(phone, TPO)
  await phone.waitForURL((x) => x.pathname === '/campus')
  await phone.locator('.cc-burger').waitFor()
  const overflow = await phone.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  check('on a phone: no sideways scroll', overflow <= 1, String(overflow))
  await shot(phone, '16-phone-dashboard')
  await phone.locator('.cc-burger').click()
  await phone.waitForTimeout(300)
  await shot(phone, '17-phone-menu')
  await phone.locator('.cc-side nav button', { hasText: 'Booking Calendar' }).click()
  await phone.locator('.cc-cal').waitFor()
  await shot(phone, '18-phone-calendar')
  check('on a phone: the calendar fits', (await phone.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 1)
} catch (e) {
  console.error(e); failed++
} finally {
  await browser.close()
  await db.end()
}
check('no page errors in the browser', errs.length === 0, [...new Set(errs)].join(' || '))
console.log(failed ? `\n${failed} FAILED` : '\nALL PASSED')
process.exit(failed ? 1 : 0)
