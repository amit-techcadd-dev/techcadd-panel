// Makes the two Campus Connect how-to PDFs in public/guides, with real screenshots of the app and made-up sample data.
// Run against a LOCAL production server with messages off, after the screens change:
//   MESSAGES=off SCHEDULER=off APP_URL=https://admission.techcadd.com npx dotenv -e .env.local -- next start -p 3000
//   npx dotenv -e .env.local -- tsx scripts/make-campus-guides.mts
// Staff screens are trimmed to the sample college before each picture, so nothing else in the database can show.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { chromium, type Locator, type Page } from 'playwright-core'
import pg from 'pg'
import { hashPassword } from '../lib/auth/password'

const BASE = 'http://localhost:3000'
const PW = 'Sample-Guide-2026!'
const stamp = Date.now().toString().slice(-6)
const COLLEGE = 'ABC College of Engineering'
const PERSON = 'Dr. Asha Kaur'
const TPO = `asha.kaur.${stamp}@abccollege.example`, ADMIN = `guide.admin.${stamp}@example.test`
const shots: Record<string, string> = {}

const db = new pg.Client({ connectionString: process.env.DATABASE_URL })
await db.connect()
const { rows: [u] } = await db.query(`insert into users (name, email, password_hash, is_active, must_change_password) values ('Head Office', $1, $2, true, false) returning id`, [ADMIN, await hashPassword(PW)])
await db.query(`insert into user_roles (user_id, role) values ($1, 'super_admin')`, [u.id])
// each run starts as a new college, so the pictures show a first-time college (local database only)
await db.query(`update colleges set name = name || ' (old ' || $2 || ')', website = null, site_host = null where name = $1`, [COLLEGE, stamp])

const browser = await chromium.launch({ channel: 'chrome', headless: true })
async function fresh(width = 1280, height = 820) {
  const page = await (await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1.5 })).newPage()
  page.setDefaultTimeout(60000)
  return page
}
const keep = async (t: Page | Locator, name: string, full = false) => {
  await (t as Page).waitForTimeout?.(350)
  const b = 'goto' in t ? await t.screenshot({ type: 'jpeg', quality: 78, fullPage: full }) : await t.screenshot({ type: 'jpeg', quality: 78 })
  shots[name] = `data:image/jpeg;base64,${b.toString('base64')}`
  writeFileSync(path.join(process.argv[2] ?? '.', `${name}.jpg`), b)
}
async function login(p: Page, email: string) {
  await p.goto(`${BASE}/login`, { waitUntil: 'networkidle' })
  await p.fill('input[name=email]', email); await p.fill('input[name=password]', PW)
  await p.getByRole('button', { name: 'Sign In' }).click()
}
/** Only the sample stays in the picture. */
const onlySample = (p: Page, mark = TPO) => p.evaluate(([m, c]) => {
  document.querySelectorAll('tbody tr').forEach((r) => { if (!r.textContent?.includes(m)) r.remove() })
  document.querySelectorAll('.chip, .cl-sites button, .cl-site').forEach((r) => { if (!r.textContent?.includes(c) && !r.textContent?.includes('abccollege')) r.remove() })
}, [mark, COLLEGE])

try {
  // ---- signing up ------------------------------------------------------------------------------------------------------
  const pub = await fresh()
  await pub.goto(`${BASE}/campus/signup`, { waitUntil: 'networkidle' })
  await keep(pub, 'signup1')
  await pub.locator('#su-name').fill(PERSON); await pub.locator('#su-phone').fill('9876543210'); await pub.locator('#su-email').fill(TPO)
  await pub.locator('#su-designation').fill('Training & Placement Officer'); await pub.locator('#su-department').fill('Training & Placement')
  await pub.getByRole('button', { name: /Continue/ }).click()
  await pub.locator('#su-collegeName').fill(COLLEGE); await pub.locator('#su-website').fill('abccollege.example'); await pub.locator('#su-city').fill('Ludhiana'); await pub.locator('#su-state').fill('Punjab')
  await pub.getByRole('button', { name: /Continue/ }).click()
  await pub.locator('#su-password').fill(PW); await pub.locator('#su-confirm').fill(PW)
  await keep(pub, 'signup3')
  await pub.getByRole('button', { name: 'Send my request' }).click()
  await pub.getByRole('heading', { name: 'Request received' }).waitFor()
  await keep(pub, 'signupDone')

  const wait = await fresh(1100, 760)
  await login(wait, TPO)
  await wait.locator('.login-error').waitFor()
  await keep(wait.locator('.login-form'), 'loginWaiting')

  // ---- staff verify ----------------------------------------------------------------------------------------------------
  const staff = await fresh(1440, 900)
  await login(staff, ADMIN)
  await staff.waitForURL((x) => x.pathname !== '/login')
  await staff.goto(`${BASE}/campus-connect`, { waitUntil: 'networkidle' })
  await staff.goto(`${BASE}/campus-connect?tab=accounts`, { waitUntil: 'networkidle' })
  await keep(staff.locator('.cc-share'), 'share')
  await staff.goto(`${BASE}/campus-connect`, { waitUntil: 'networkidle' })
  await staff.locator('.college-bell em').waitFor()
  await staff.locator('.college-bell').click()
  await staff.locator('.pop-row', { hasText: 'College sign-ups' }).waitFor()
  await keep(staff.locator('.notif-pop'), 'bell')
  await staff.locator('.college-bell').click()
  await onlySample(staff)
  await keep(staff.locator('.cx-requests'), 'accounts')
  await staff.reload({ waitUntil: 'networkidle' })
  await staff.locator('tr', { hasText: TPO }).getByRole('button', { name: 'Approve' }).click()
  await staff.waitForURL(/\/campus-connect\/college\//)
  await staff.locator('tr', { hasText: TPO }).getByText('Active').waitFor()
  const collegeUrl = staff.url().split('?')[0]

  // ---- the portal ------------------------------------------------------------------------------------------------------
  const tpo = await fresh()
  await login(tpo, TPO)
  await tpo.waitForURL((x) => x.pathname === '/campus')
  await tpo.locator('.cc-side').waitFor()
  await keep(tpo, 'dashboard')
  const nav = (n: string) => tpo.locator('.cc-side nav button', { hasText: n }).click()
  await nav('Booking Calendar'); await tpo.locator('.cc-cal').waitFor()
  await keep(tpo.locator('.cc-main'), 'calendar')
  await nav('Training & Technology'); await tpo.locator('.cc-prog').first().waitFor()
  await keep(tpo, 'catalogue')
  await nav('My College Profile'); await tpo.waitForTimeout(300)
  await keep(tpo, 'profile')
  await nav('Help & Support'); await tpo.locator('.cc-guide').waitFor()
  await keep(tpo, 'help')
  await nav('Book an Activity'); await tpo.locator('.cc-activities').waitFor()
  await keep(tpo, 'book1')
  await tpo.locator('.cc-activities button', { hasText: 'Technical Seminar' }).click()
  const when = new Date(Date.now() + (25 + Number(stamp) % 60) * 86400_000 + 5.5 * 3600_000).toISOString().slice(0, 10)
  await tpo.getByLabel(/^Topic/).fill('Artificial Intelligence in Engineering')
  await tpo.getByLabel(/^Preferred date/).fill(when)
  await tpo.getByLabel(/^Department/).fill('Computer Science')
  await tpo.getByLabel(/^Expected strength/).fill('120')
  await tpo.getByLabel(/^Venue/).fill('Main Auditorium')
  await keep(tpo.locator('form.panel'), 'book2')
  await tpo.getByRole('button', { name: 'Submit request' }).click()
  await tpo.locator('.cc-flash').waitFor()
  await keep(tpo, 'bookings')
  const no = (await tpo.locator('tr', { hasText: 'Artificial Intelligence' }).locator('.id-text').innerText()).trim()

  // ---- staff answer ----------------------------------------------------------------------------------------------------
  await staff.goto(`${BASE}/campus-connect?tab=bookings`, { waitUntil: 'networkidle' })
  await staff.locator('tr', { hasText: no }).getByRole('button', { name: 'Open' }).click()
  await staff.getByRole('button', { name: 'Confirm' }).waitFor()
  const { rows: [branch] } = await db.query(`select id from branches where is_active and status = 'active' and name ilike '%demo%' limit 1`)
  if (branch) await staff.getByLabel(/^Branch/).selectOption(branch.id)
  await keep(staff.locator('.modal, [role=dialog]').first(), 'staffBooking')
  await staff.getByRole('button', { name: 'Confirm' }).click()
  await staff.locator('tr', { hasText: no }).getByText('Confirmed').waitFor()
  await onlySample(staff, no)
  await keep(staff.locator('.table-panel').first(), 'staffBookings')
  await staff.reload({ waitUntil: 'networkidle' })
  await staff.locator('tr', { hasText: no }).getByRole('button', { name: 'Open' }).click()
  await staff.getByRole('button', { name: 'Run as seminar' }).click()
  await staff.waitForURL(/\/events\/[\w-]+\/edit/)
  const evId = new URL(staff.url()).pathname.split('/')[2]
  await staff.goto(`${BASE}/events/${evId}`, { waitUntil: 'networkidle' })
  await keep(staff.locator('.page-container').first(), 'seminar')
  await staff.goto(collegeUrl, { waitUntil: 'networkidle' })
  await keep(staff, 'collegePage')
  await staff.locator('.cc-tabs button', { hasText: 'Calendar' }).click()
  await staff.locator('.cc-mday .chip.sem').first().waitFor()
  await keep(staff.locator('.cc-tabs + .panel').first(), 'staffCalendar')
  await staff.goto(`${BASE}/college-leads`, { waitUntil: 'networkidle' })
  await onlySample(staff)
  await keep(staff.locator('.table-panel').first(), 'leads')

  await tpo.reload({ waitUntil: 'networkidle' })
  await nav('My Bookings')
  await tpo.locator('tr', { hasText: no }).locator('.id-text').click()
  await keep(tpo.locator('.modal, [role=dialog]').first(), 'bookingDetail')
  await tpo.keyboard.press('Escape')
  await tpo.reload({ waitUntil: 'networkidle' })
  await nav('Notifications'); await tpo.waitForTimeout(500)
  await keep(tpo, 'notices')
} finally {
  await db.end()
}

// ---- the pages -------------------------------------------------------------------------------------------------------------
const logo = `data:image/png;base64,${readFileSync('public/tce-logo.png').toString('base64')}`
const pic = (name: string, caption: string, small = false) => `<figure class="${small ? 'small' : ''}"><img src="${shots[name]}" alt=""><figcaption>${caption}</figcaption></figure>`
const steps = (...s: string[]) => `<ol class="steps">${s.map((x) => `<li>${x}</li>`).join('')}</ol>`
const tip = (x: string) => `<p class="tip"><b>Tip.</b> ${x}</p>`
const note = (x: string) => `<p class="note"><b>Please note.</b> ${x}</p>`
const table = (head: string[], rows: string[][]) => `<table><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`
const chapter = (n: number, title: string, about: string, body: string) => `<section class="chapter"><p class="num">Part ${n}</p><h2>${title}</h2><p class="lead">${about}</p>${body}</section>`
const cover = (kind: string, title: string, about: string) => `<section class="cover"><img class="logo" src="${logo}" alt="techcadd"><div><p class="eyebrow">Campus Connect · ${kind}</p><h1>${title}</h1><p>${about}</p></div><p class="foot">admission.techcadd.com · November 2026</p></section>`
const contents = (items: string[]) => `<section class="toc"><h2>What is inside</h2><ol>${items.map((x) => `<li>${x}</li>`).join('')}</ol></section>`
const CSS = `
@page { size: A4; margin: 16mm 15mm 18mm; }
* { box-sizing: border-box; } body { margin: 0; font: 10.5pt/1.55 'Segoe UI', Arial, sans-serif; color: #2a3052; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.cover { height: 258mm; display: flex; flex-direction: column; justify-content: space-between; padding: 14mm; border-radius: 6mm; background: linear-gradient(150deg, #10186a, #060a30 70%); color: #fff; break-after: page; }
.cover .logo { width: 56mm; padding: 4mm 5mm; border-radius: 3mm; background: #fff; } .eyebrow { margin: 0 0 4mm; color: #c9f74a; font-size: 10pt; font-weight: 700; letter-spacing: .12em; text-transform: uppercase; }
.cover h1 { margin: 0 0 5mm; font: 400 40pt/1.08 Georgia, serif; } .cover p { max-width: 130mm; font-size: 12.5pt; } .cover .foot { margin: 0; color: #ffffffa8; font-size: 10pt; }
.toc { break-after: page; } .toc ol { padding: 0; list-style: none; counter-reset: t; } .toc li { counter-increment: t; display: flex; gap: 5mm; padding: 3mm 0; border-bottom: 1px solid #e8eaf6; font-size: 12pt; color: #10186a; } .toc li::before { content: counter(t); width: 8mm; font-weight: 700; color: #4a4af4; }
h2 { margin: 0 0 2mm; font: 400 23pt/1.15 Georgia, serif; color: #10186a; } h3 { margin: 6mm 0 2mm; font-size: 12.5pt; color: #0f1437; break-after: avoid; }
.chapter { break-before: page; } .num { margin: 0 0 1mm; color: #4a4af4; font-size: 9.5pt; font-weight: 700; letter-spacing: .1em; text-transform: uppercase; } .lead { margin: 0 0 5mm; font-size: 11.5pt; color: #4b5170; }
p { margin: 0 0 3mm; } b { color: #0f1437; }
.steps { margin: 0 0 4mm; padding: 0; list-style: none; counter-reset: s; } .steps li { counter-increment: s; position: relative; margin-bottom: 2mm; padding-left: 9mm; break-inside: avoid; } .steps li::before { content: counter(s); position: absolute; left: 0; top: .3mm; display: grid; place-items: center; width: 6mm; height: 6mm; border-radius: 50%; background: #10186a; color: #fff; font-size: 8.5pt; font-weight: 700; }
figure { margin: 3mm 0 5mm; break-inside: avoid; } figure img { display: block; max-width: 100%; max-height: 92mm; margin: 0 auto; border: 1px solid #dfe2f2; border-radius: 2.5mm; } figure.small img { max-width: 60%; max-height: 70mm; } figcaption { margin-top: 1.5mm; text-align: center; color: #6b7394; font-size: 9pt; }
.tip, .note { padding: 3mm 4mm; border-radius: 2.5mm; break-inside: avoid; } .tip { background: #f0fdf4; color: #166534; } .tip b { color: #166534; } .note { background: #fffbeb; color: #854d0e; } .note b { color: #854d0e; }
table { width: 100%; margin: 2mm 0 5mm; border-collapse: collapse; font-size: 9.5pt; break-inside: avoid; } th { padding: 2mm 3mm; background: #10186a; color: #fff; text-align: left; font-weight: 600; } td { padding: 2mm 3mm; border-bottom: 1px solid #e8eaf6; vertical-align: top; } td:first-child { font-weight: 600; color: #0f1437; white-space: nowrap; } .dot { display: inline-block; width: 3mm; height: 3mm; margin-right: 1.5mm; border-radius: 1mm; vertical-align: -.3mm; }
`
const page = (body: string) => `<!doctype html><html><head><meta charset="utf-8"><style>${CSS}</style></head><body>${body}</body></html>`
const dot = (c: string) => `<span class="dot" style="background:${c}"></span>`

const STATUS_ROWS = [
  ['Draft', 'Saved, but not sent to techcadd yet.', 'Open it and send it when you are ready.'],
  ['Submitted', 'techcadd has your request.', 'Nothing. We will come back to you.'],
  ['Under review', 'Our team is looking at it.', 'Nothing yet.'],
  ['Approved', 'Your date is held for you.', 'Wait for the confirmation.'],
  ['Confirmed', 'It is happening. Date and team are final.', 'Keep the venue ready. Share the student link if you have one.'],
  ['Rescheduling requested', 'You asked for another date. Your old date stays booked until we answer.', 'Wait for our answer.'],
  ['Completed', 'The activity is done.', 'Please give your feedback.'],
  ['Rejected / Cancelled', 'It will not go ahead. The reason, if any, is in your notifications.', 'You can request again with Repeat.'],
]

const college = page([
  cover('College guide', 'How to use Campus Connect', 'A simple guide for TPOs, faculty, HODs, principals and placement coordinators: from your first sign-in to certificates and feedback.'),
  contents(['Signing up and signing in', 'Your dashboard', 'Booking an activity', 'Following your booking', 'The calendar', 'Changing or cancelling a booking', 'Student sign-up, attendance and certificates', 'The rest of your portal', 'Questions people ask']),
  chapter(1, 'Signing up and signing in', 'Your login is made in three short steps. Our team then checks that you are from the college.', [
    '<h3>Sign up</h3>',
    steps('Open <b>admission.techcadd.com/campus/signup</b>.', 'Choose what you are: TPO, College staff, Head of Department, Principal / Director, Placement coordinator or Other.', 'Enter your name, mobile number and official e-mail. <b>The e-mail is your login.</b>', 'Enter your college. If it is already with us, you simply join it.', 'Choose a password: at least 10 characters, with a letter and a number. Then press <b>Send my request</b>.'),
    pic('signup1', 'Step 1 of the sign-up form'),
    pic('signupDone', 'What you see once your request is sent'),
    '<h3>Wait for approval</h3>',
    '<p>You cannot sign in until techcadd approves your request. If you try early, the sign-in page tells you it is still waiting.</p>',
    pic('loginWaiting', 'The sign-in page before your account is approved', true),
    '<h3>Sign in</h3>',
    '<p>When you are approved, we send you an e-mail with a <b>Sign in</b> button and this guide. Use your e-mail and the password you chose.</p>',
    tip('Forgot your password? Press <b>Forgot Password?</b> on the sign-in page and we will e-mail you a link.'),
  ].join('')),
  chapter(2, 'Your dashboard', 'The first page you see after signing in. It shows what is coming up and what needs you.', [
    pic('dashboard', 'The dashboard of a new college'),
    table(['On the page', 'What it is for'], [
      ['Getting started', 'Your first steps. It goes away once they are done.'],
      ['The number cards', 'Activities booked, upcoming, waiting for approval and completed. Press one to open your bookings.'],
      ['Upcoming activities', 'What is next on your calendar.'],
      ['Your TECHCADD contact', 'Your relationship manager, once one is assigned.'],
      ['Latest notifications', 'Every update on your bookings. We also e-mail these to you.'],
    ]),
    '<p>The menu on the left opens everything else. On a phone, press the three lines at the top to open it.</p>',
  ].join('')),
  chapter(3, 'Booking an activity', 'Seminars, workshops, industrial visits, college events, guest lectures, placement drives, career guidance and technology demonstrations.', [
    steps('Press <b>Book an Activity</b> in the menu.', 'Choose the activity.', 'Your college and contact details are already filled in. Add the topic, preferred date, time, department, expected students and venue.', 'Press <b>Submit request</b>. Not ready? Press <b>Save as draft</b> and finish it later.'),
    pic('book1', 'Choose what you would like to organise'),
    pic('book2', 'The request form'),
    '<p>You get a booking number straight away, a message on screen and an e-mail.</p>',
    pic('bookings', 'My Bookings after sending a request'),
    tip('Give an <b>alternate date</b> too. If your first date is taken, we can confirm the other one without coming back to you.'),
    note('A request does not hold the date. The date is yours once techcadd approves it.'),
  ].join('')),
  chapter(4, 'Following your booking', 'Every booking shows how far it has gone. Press its number in My Bookings to see the details.', [
    pic('bookingDetail', 'A booking’s details, with its progress at the top'),
    table(['Status', 'What it means', 'What you do'], STATUS_ROWS),
    '<p>Each time a booking moves on, you get an e-mail and a notification with the date, venue and the techcadd team member with their phone number. The day before, we remind you.</p>',
    pic('notices', 'Notifications & Announcements'),
  ].join('')),
  chapter(5, 'The calendar', 'See which days are open, then press a day to start a request for it.', [
    pic('calendar', 'Booking Calendar'),
    table(['Colour', 'What it means'], [
      [`${dot('#22c55e')}Green dot`, 'Available: you can ask for this date.'],
      [`${dot('#fde047')}Yellow`, 'You have a request waiting for this date.'],
      [`${dot('#fca5a5')}Red`, 'Not available: fully booked or closed.'],
      [`${dot('#10186a')}Navy`, 'Your booking: this date is held for you.'],
      [`${dot('#e6e8f2')}Grey`, 'The date has passed.'],
    ]),
  ].join('')),
  chapter(6, 'Changing or cancelling a booking', 'Plans change. Both are in My Bookings & Activity History.', [
    '<h3>Ask for another date</h3>',
    steps('Press <b>Reschedule</b> next to an approved or confirmed booking.', 'Choose the new date and say why.', 'Press <b>Send request</b>. Your current date stays booked until we answer, so you never lose it.'),
    '<h3>Cancel</h3>',
    steps('Press <b>Cancel</b> next to the booking.', 'The page asks you to confirm. Press <b>Cancel booking</b>, or <b>Keep it</b> if you changed your mind.'),
    note('Cancelling frees your date, and students can no longer sign up on the activity’s link. We are told at once.'),
    '<h3>Book the same again</h3>',
    '<p>Press <b>Repeat</b> next to any booking. The form opens with the same details: just choose a new date.</p>',
  ].join('')),
  chapter(7, 'Student sign-up, attendance and certificates', 'When an activity runs as a seminar, your students get their own sign-up link.', [
    steps('Open the booking in My Bookings.', 'Press <b>Open the student sign-up page</b>. Share that page’s link with your students.', 'Students join with their name, e-mail and mobile number. If there is a quiz, they take it there too.', 'See who joined under <b>Certificates & Documents</b>, and download the <b>Attendance sheet</b>.'),
    '<p><b>Certificates & Documents</b> also holds photographs, event reports, placement reports, feedback summaries and brochures that we share with you.</p>',
    tip('Students do not need a login or an account.'),
  ].join('')),
  chapter(8, 'The rest of your portal', 'What each remaining menu item does.', [
    table(['Menu item', 'What you can do there'], [
      ['Placement &amp; Recruitment', 'See drives open to your college, with eligibility, package, dates and the student registration link. You can also request a placement drive.'],
      ['Training &amp; Technology Catalogue', 'Browse what we offer by domain, and press <b>Request a session</b> on any programme.'],
      ['My College Profile', 'Keep your details and your college’s up to date. Yours change at once; the college’s are checked by us first.'],
      ['Feedback &amp; Suggestions', 'Rate completed activities and send ideas.'],
      ['Notifications &amp; Announcements', 'Every update and announcement. A red number means something new.'],
      ['Help &amp; Support', 'Your relationship manager’s details, this guide, and a form to ask for help.'],
      ['Profile &amp; Account Settings', 'At the bottom of the menu: change your password, or sign out.'],
    ]),
    pic('catalogue', 'Training & Technology Catalogue'),
    pic('help', 'Help & Support'),
  ].join('')),
  chapter(9, 'Questions people ask', 'Quick answers.', [
    table(['Question', 'Answer'], [
      ['It says my request is waiting', 'techcadd has not approved it yet. We e-mail you the moment it is done.'],
      ['I did not get the e-mail', 'Check your spam folder, and that you signed up with the right e-mail. Still nothing? Ask your techcadd contact.'],
      ['I forgot my password', 'Press Forgot Password? on the sign-in page.'],
      ['A date is red', 'It is full or closed. Choose another, or give an alternate date.'],
      ['Can colleagues join too?', 'Yes. Each signs up with their own e-mail and the same college name, on the same link.'],
      ['Can other colleges see my bookings?', 'No. You only ever see your own college.'],
    ].map(([a, b]) => [a, b])),
  ].join('')),
].join(''))

const staffGuide = page([
  cover('Staff guide', 'Running Campus Connect', 'For head office and branch staff: approving colleges, answering bookings, running seminars and following up.'),
  contents(['How it all fits together', 'Sharing the sign-up link', 'Approving a college login', 'Answering a booking', 'Running it as a seminar', 'Calendar, dates and capacity', 'Colleges, catalogue, placement and documents', 'College Leads and sites', 'E-mails, reminders and who can do what']),
  chapter(1, 'How it all fits together', 'Colleges work in their portal; you work in the panel under Events.', [
    steps('A college signs up on the open link. <b>You approve</b> the login, and they get a success e-mail with their guide.', 'They request an activity. <b>You confirm</b> it with a date, branch and trainer.', 'You <b>run it as a seminar</b>: QR sign-up, quiz and certificates.', 'Everyone who joins becomes a <b>College Lead</b> and a <b>Lead</b> in the branch.', 'After the day you <b>mark it completed</b>, and the college gives feedback.'),
    '<h3>Where to look each day</h3>',
    '<p>The <b>college icon</b> (a graduation cap) at the top of the panel shows a number when something is waiting. Press it, then press a line to go straight there. You are also e-mailed.</p>',
    pic('bell', 'The college icon’s list', true),
  ].join('')),
  chapter(2, 'Sharing the sign-up link', 'One link for TPOs, college staff and everyone else.', [
    pic('share', 'Campus Connect → Accounts'),
    '<p>Press <b>Copy sign-up link</b> at the top of Campus Connect and send it on WhatsApp or by e-mail. The QR code to print or show is under <b>Accounts</b>. Both guides can be downloaded from the top of Campus Connect.</p>',
  ].join('')),
  chapter(3, 'Approving a college login', 'Nobody gets in until someone approves them.', [
    steps('Open <b>Campus Connect</b>. It opens on <b>Requests</b>: colleges waiting for an answer.', 'Press <b>View</b> to see everything about the college. A quick call is a good idea if you do not know them.', 'Press <b>Approve</b>. The college’s own page opens. Or press <b>Turn down</b> and write why: they are told by e-mail.'),
    pic('accounts', 'The Requests tab'),
    '<p>When you verify, they immediately get a success e-mail with their login details, first steps and the college guide as a PDF. The college’s page tells you it went out.</p>',
    '<h3>The college’s own page</h3><p>Press <b>View</b> on any college for everything about it: its people, bookings, seminars, its own calendar, placement drives, documents, feedback and messages. Open a booking there to answer it.</p>',
    pic('collegePage', 'A college’s page'),
    note('If the page says the e-mail could not be sent, the login is still on. Tell them yourself, and check Settings → E-mail.'),
    '<p>The <b>Accounts</b> tab lists every login:</p>',
    table(['Button', 'What it does'], [
      ['Make an account', 'Make a login yourself. The password shows once: give it to them. They also get a welcome e-mail.'],
      ['New password', 'Makes a new password for someone locked out. They change it at their next sign-in.'],
      ['Block', 'Switches their login off.'],
      ['Switch on', 'Lets a blocked or turned-down person back in, and sends them the success e-mail.'],
    ]),
  ].join('')),
  chapter(4, 'Answering a booking', 'Campus Connect → Bookings. Those needing an answer are at the top. Press Open.', [
    pic('staffBooking', 'A booking, with its progress and what to do next'),
    table(['Button', 'What it does', 'College told?'], [
      ['Under review', 'Shows the college you are looking at it.', 'Yes'],
      ['Approve', 'Holds the date while you arrange the team.', 'Yes'],
      ['Confirm', 'Final. Date, branch and trainer are set.', 'Yes'],
      ['Reject', 'Turns it down. Write why in the note first.', 'Yes'],
      ['Accept new date / Keep old date', 'Answers a request to move it.', 'Yes'],
      ['Move to this date', 'Moves it yourself. Its seminar moves too.', 'Yes'],
      ['Save team', 'Saves the branch and trainer only.', 'No'],
      ['Mark completed', 'Appears from the day of the activity. Enter how many attended.', 'Yes'],
      ['Cancel it', 'Cancels a confirmed booking. Its seminar stops taking sign-ups.', 'Yes'],
    ]),
    '<p>You cannot approve a date that is closed or full, or put one person on two activities in the same slot: the panel tells you why.</p>',
    pic('staffBookings', 'The Bookings tab'),
  ].join('')),
  chapter(5, 'Running it as a seminar', 'For a QR sign-up, a quiz and certificates. Optional, but it is what creates College Leads.', [
    steps('Open an approved or confirmed booking. Choose the <b>Branch</b>: it is required.', 'Press <b>Run as seminar</b>. The seminar opens with the college, date and venue filled in.', 'Add the quiz and certificate design if you want them, and save.', 'Share the QR code or link. The college sees the same link in its portal.'),
    pic('seminar', 'The seminar page'),
    tip('If you move the booking, the seminar moves with it. If the booking is cancelled, the seminar stops taking sign-ups by itself.'),
  ].join('')),
  chapter(6, 'Calendar, dates and capacity', 'Campus Connect → Calendar shows every college’s bookings and every seminar in one place.', [
    '<p>Seminars and workshops always look different: purple with a broadcast sign, and they open the seminar. Bookings are coloured by status: yellow waiting, blue approved, green confirmed. Use <b>Everything</b>, <b>Seminars only</b> or <b>College bookings only</b> to choose. Each college’s page has its own calendar too.</p>',
    pic('staffCalendar', 'A college’s calendar, with its seminar'),
    table(['Task', 'How'], [
      ['Close a date', 'Press <b>Close</b> on the day and write why. Colleges see it as not available, but do not see the reason.'],
      ['Open it again', 'Press <b>Open</b> on the day.'],
      ['Activities a day', 'Set the number at the top and press <b>Save</b>. Default: 3.'],
    ]),
  ].join('')),
  chapter(7, 'Colleges, catalogue, placement and documents', 'The other tabs of Campus Connect.', [
    table(['Tab', 'What to do there'], [
      ['Delete (bin icon)', 'Under Requests and Colleges. Permanently deletes a college that never really started. One with active logins, live or completed bookings or placement drives is refused, and the page says why.'],
      ['Colleges', 'Add colleges, press a name to open its page, and <b>assign a relationship manager</b> so TPOs see who to contact. Accept or refuse profile changes a college asks for.'],
      ['Placement', 'Add drives for one college or all, publish them, and make a student registration link.'],
      ['Catalogue', 'Add descriptions, duration and audience to programmes. Colleges see these.'],
      ['Documents', 'Upload certificates, photographs and reports for a college.'],
      ['Feedback &amp; messages', 'Read ratings, and answer support requests: your answer reaches them by e-mail and in the portal.'],
      ['Notices', 'Post an announcement to one college or all, by e-mail too if you like.'],
      ['Reports', 'Activities by month, type, department and branch, feedback scores, and leads from colleges.'],
    ]),
  ].join('')),
  chapter(8, 'College Leads and sites', 'Everyone who comes through a college, with their quiz result.', [
    pic('leads', 'Events → College Leads'),
    table(['Column', 'What it shows'], [
      ['College &amp; site', 'The college and its website. The same appears on Leads.'],
      ['Quiz score / Result', 'From the seminar’s quiz.'],
      ['Came from', 'Quiz, seminar sign-up, the open link, or added by hand.'],
      ['Branch &amp; lead', 'The branch it went to and its lead number, or Waiting.'],
    ]),
    steps('<b>Add site</b>: save a college’s website.', '<b>Add lead</b>: type one in. <b>Upload</b>: many at once from a file (the sample file shows the columns). <b>Export</b>: download the list.', 'For a past seminar, use <b>Add N who signed up</b> on the seminar to bring those people in.'),
  ].join('')),
  chapter(9, 'E-mails, reminders and who can do what', 'What goes out by itself, so you do not have to.', [
    table(['When', 'College gets', 'Staff get'], [
      ['Someone signs up', '“Request received”', 'Alert and college icon'],
      ['You verify', 'Success e-mail with guide', 'On-screen confirmation'],
      ['You turn down', 'E-mail with your reason', '–'],
      ['Booking requested', 'Acknowledgement', 'Alert and college icon'],
      ['You approve or confirm', 'E-mail with date, venue and team', '–'],
      ['College asks for a new date or cancels', 'Acknowledgement', 'Alert (the college icon also counts new-date requests)'],
      ['The day before', 'Reminder', 'The assigned trainer is reminded'],
      ['2 days after completion, no feedback', 'Asked once for feedback', '–'],
    ]),
    '<p>You can change the wording under <b>Message Templates</b>. Reminders go out with the daily reminders job.</p>',
    '<h3>Who can do what</h3>',
    '<p>By default Campus Connect is for head office, and branch managers see College Leads for their own branch. Give others access under <b>Roles &amp; Permissions</b>. Each power has its own tick: verify accounts, approve bookings, assign a team, mark complete and so on.</p>',
    note('E-mails only go out once <b>Settings → E-mail</b> is set up. Test it there first.'),
  ].join('')),
].join(''))

mkdirSync('public/guides', { recursive: true })
const footer = (name: string) => `<div style="width:100%;padding:0 15mm;font:8px Arial;color:#9aa1bd;display:flex;justify-content:space-between"><span>techcadd · Campus Connect · ${name}</span><span class="pageNumber"></span></div>`
for (const [file, html, name] of [['campus-connect-college-guide.pdf', college, 'College guide'], ['campus-connect-staff-guide.pdf', staffGuide, 'Staff guide']] as const) {
  const p = await browser.newPage()
  await p.setContent(html, { waitUntil: 'load' })
  await p.pdf({ path: path.join('public/guides', file), format: 'A4', printBackground: true, displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: footer(name), preferCSSPageSize: true })
  await p.close()
}
await browser.close()
console.log('made the guides')
process.exit(0)
