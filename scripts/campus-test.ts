// Campus Connect and College Leads against the real DB, in ONE rolled-back transaction: the open sign-up (login off until
// verified, no way to tell who has an account), staff-made accounts, bookings from request to feedback, slots (closed date,
// full day, same person twice), one college never seeing another's, a seminar's quiz takers becoming College Leads with
// their score, Add site showing on the Lead too, and who may do what.
import { and, eq, sql } from 'drizzle-orm'
import { db, pool } from '../lib/db/client'
import { verifyPassword } from '../lib/auth/password'
import { ALL_PERMS, can, DEFAULT_ROLE } from '../lib/auth/permissions'
import { branches, campusBookings, campusContacts, collegeLeads, colleges, enquiries, eventParticipants, events, lookups, users } from '../lib/db/schema'
import { applyTenant, type Actor, type Tx } from '../lib/db/withTenant'
import { createServer } from 'node:net'
import type { AddressInfo } from 'node:net'
import { smtp } from '../lib/notify/providers'
import { campusLoginMessage } from '../modules/auth/login'
import { approvedMail } from '../modules/campus/notify'
import { signupProblems } from '../modules/campus/signup-rules'
import { attendanceSheet, collegeDetail, deleteCollege, campusAlerts, campusRemindersDue, campusReports, campusSignup, cancelBooking, collegeCalendar, contactOf, createContact, decideBooking, decideCollegeChanges, decideContact, documentFile, addDocument, listBookings, listColleges, masterCalendar, portalData, requestReschedule, runAsSeminar, saveBooking, sendMessage, replyMessage, setBlockedDate, submitFeedback, updateProfile, driveRegistrationLink, saveDrive } from '../modules/campus/service'
import { addCollegeLead, assignCollegeLead, collegeLeadsFromEvent, deleteCollegeLead, listCollegeLeads, saveCollegeSite } from '../modules/college-leads/service'
import { createEvent, joinEventIn } from '../modules/events/service'
import { listEnquiries } from '../modules/enquiries/service'
import { EXPORTS } from '../modules/exports/lists'

class Rollback extends Error {}
let failed = 0
const check = (n: string, ok: boolean, x = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x ? ' - ' + x : ''}`); if (!ok) failed++ }
async function throws(tx: Tx, name: string, fn: () => Promise<unknown>, match?: RegExp) {
  await tx.execute(sql`savepoint sp`)
  try { await fn(); check(name, false, 'expected error') }
  catch (e) { await tx.execute(sql`rollback to savepoint sp`); const msg = String(e) + ' ' + String((e as { cause?: unknown }).cause ?? ''); check(name, !match || match.test(msg), match ? msg.slice(0, 160) : '') }
}
const as = async (tx: Tx, a: Actor) => { await tx.execute(sql`reset role`); await applyTenant(tx, a) }
/** As the server's own connection (withSystem): the app role, head office context. */
const owner = async (tx: Tx) => { await tx.execute(sql`reset role`); await tx.execute(sql`set local role techcadd_app`); await tx.execute(sql`select set_config('app.is_super', 'true', true), set_config('app.branch_id', '', true), set_config('app.user_id', '', true), set_config('app.role', 'system', true), set_config('app.perms', '', true)`) }
const future = (days: number) => new Date(Date.now() + days * 86400_000 + 5.5 * 3600_000).toISOString().slice(0, 10)
const signup = (email: string, over: Record<string, unknown> = {}) => ({ type: 'tpo' as const, name: 'Asha Kaur', phone: `98${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`, email, password: 'College@2026x', collegeName: 'Alpha Test College', website: 'https://www.alphatest.edu.in/about', city: 'Nowhereville', designation: 'TPO', ...over })
const booking = (d: string, over: Record<string, unknown> = {}) => ({ activity: 'technical_seminar' as const, topic: 'Generative AI', preferredDate: d, preferredTime: 'morning' as const, department: 'CSE', targetStudents: 'B.Tech', expectedStrength: 80, venue: 'Auditorium', ...over })

async function main() {
  try {
    await db.transaction(async (tx) => {
      const [a] = await tx.insert(branches).values({ code: 'CC1', name: 'Campus Branch A', city: 'Campusville', status: 'active' }).returning()
      const [b] = await tx.insert(branches).values({ code: 'CC2', name: 'Campus Branch B', city: 'Otherville', status: 'active' }).returning()
      const [staffUser] = await tx.insert(users).values({ name: 'Head Office Tester', email: 'ho-campus@example.test', passwordHash: 'x', branchId: null }).returning()
      const [trainer] = await tx.insert(users).values({ name: 'Trainer One', email: 'trainer-campus@example.test', passwordHash: 'x', branchId: a.id }).returning()
      const ho: Actor = { userId: staffUser.id, role: 'super_admin', roles: ['super_admin'], perms: ALL_PERMS, branchId: null }
      const nobody: Actor = { userId: trainer.id, role: 'trainer', roles: ['trainer'], perms: DEFAULT_ROLE.trainer.perms, branchId: a.id }
      const mgrA: Actor = { userId: trainer.id, role: 'branch_manager', roles: ['branch_manager'], perms: DEFAULT_ROLE.branch_manager.perms, branchId: a.id }
      const mgrB: Actor = { userId: trainer.id, role: 'branch_manager', roles: ['branch_manager'], perms: DEFAULT_ROLE.branch_manager.perms, branchId: b.id }
      await owner(tx)

      // ---- ticks -------------------------------------------------------------------------------------------------------
      check('every campus power has its own tick; head office holds them; a branch manager only college leads', can(ho, 'staff', 'campus') && !can(mgrA, 'read', 'campus') && can(mgrA, 'read', 'collegelead') && !can(mgrA, 'assign', 'collegelead'))
      check('a campus contact has no tick at all', DEFAULT_ROLE.campus_contact.perms.length === 0 && DEFAULT_ROLE.campus_contact.kind === 'partner')
      check('the three new downloads exist with their ticks', EXPORTS['college-leads'].perm.join() === 'export,collegelead' && EXPORTS['campus-bookings'].perm.join() === 'export,campus' && EXPORTS['campus-colleges'].perm.join() === 'export,campus')

      // ---- the open link -----------------------------------------------------------------------------------------------
      await campusSignup(signup('asha@alphatest.example') as never, tx)
      const [asha] = await tx.select().from(users).where(eq(users.email, 'asha@alphatest.example'))
      check('sign-up: a login made switched off, no branch, with the password they chose', !!asha && !asha.isActive && asha.branchId === null && !asha.mustChangePassword && await verifyPassword(asha.passwordHash, 'College@2026x'))
      const ashaC = (await contactOf(asha.id, tx))!
      check('sign-up: waiting to be verified, as what they said they are', ashaC.status === 'pending' && ashaC.selfSignup && ashaC.type === 'tpo')
      const [alpha] = await tx.select().from(colleges).where(eq(colleges.id, ashaC.collegeId))
      check('sign-up: the college made, unverified, with its site cleaned to the host', alpha.status === 'pending' && alpha.siteHost === 'alphatest.edu.in' && alpha.website === 'https://alphatest.edu.in')
      check('a waiting account reaches nothing', (await portalData(asha.id, tx)) === null)
      const ashaHash = asha.passwordHash
      const signupAgain = await campusSignup(signup('ASHA@alphatest.example', { name: 'Someone Else', password: 'Another@2026x', collegeName: 'Attacker College' }) as never, tx)
      const [still] = await tx.select().from(users).where(eq(users.id, asha.id))
      const [attacker] = await tx.select().from(colleges).where(eq(colleges.name, 'Attacker College'))
      check('the same e-mail again: same answer, nothing changes, nothing made', still.passwordHash === ashaHash && still.name === 'Asha Kaur' && !attacker)
      check('the same e-mail again: its owner (not what was typed) gets told it is still waiting', signupAgain.existing?.state === 'waiting' && signupAgain.existing.name === 'Asha Kaur' && signupAgain.existing.email === 'asha@alphatest.example')
      check('at sign-in, after the right password: a waiting login is told why', /waiting to be verified/.test(campusLoginMessage({ status: 'pending' }) ?? ''))
      check('at sign-in: a turned-down login hears the reason; an active one hears nothing', /Not a college: no/.test(campusLoginMessage({ status: 'rejected', reason: 'Not a college: no' }) ?? '') && campusLoginMessage({ status: 'active' }) === null)
      check('the form shows every problem at its own field', Object.keys(signupProblems({ type: 'other', name: '', phone: '123', email: 'x', password: 'short', collegeName: '', website: 'not a site' } as never)).sort().join() === 'collegeName,email,name,otherType,password,phone,website')
      check('names with titles are fine', !signupProblems(signup('t@alphatest.example', { name: 'Dr. (Mrs.) A. K. Sharma' }) as never).name)
      check('a good form has no problems', Object.keys(signupProblems(signup('fine@alphatest.example') as never)).length === 0)
      await campusSignup(signup('ravi@alphatest.example', { type: 'other', otherType: 'Dean of Students', name: 'Ravi Singh', collegeName: 'alpha test college', website: '' }) as never, tx)
      const raviU = (await tx.select().from(users).where(eq(users.email, 'ravi@alphatest.example')))[0]
      const ravi = (await contactOf(raviU.id, tx))!
      check('another person of the college joins the same college, with their own role', ravi.collegeId === alpha.id && ravi.otherType === 'Dean of Students')
      await throws(tx, 'a weak password is refused', () => campusSignup(signup('weak@alphatest.example', { password: 'short' }) as never, tx))
      await throws(tx, '"other" must say what', () => campusSignup(signup('other@alphatest.example', { type: 'other' }) as never, tx), /what you are/)
      await throws(tx, 'a link as the college name is refused', () => campusSignup(signup('link@alphatest.example', { collegeName: 'visit https://spam.example' }) as never, tx), /name only/)
      const [signupLead] = await tx.select().from(collegeLeads).where(and(eq(collegeLeads.collegeId, alpha.id), eq(collegeLeads.source, 'signup')))
      check('whoever signs up is also a college lead, under its site', !!signupLead && signupLead.siteHost === 'alphatest.edu.in')

      await throws(tx, 'without the tick nobody verifies', () => decideContact(nobody, ashaC.id, 'approve', null, tx), /Forbidden/)
      await throws(tx, 'turning down needs a reason', () => decideContact(ho, ravi.id, 'reject', '', tx), /why/)
      const told = await decideContact(ho, ashaC.id, 'approve', null, tx)
      const [on] = await tx.select().from(users).where(eq(users.id, asha.id))
      check('verified: the login is on, the college verified, and they are told', on.isActive && told.firstApproval && (await tx.select().from(colleges).where(eq(colleges.id, alpha.id)))[0].status === 'verified')
      await decideContact(ho, ravi.id, 'reject', 'Not on the staff list', tx)
      check('turned down: the login stays off', !(await tx.select().from(users).where(eq(users.id, raviU.id)))[0].isActive)

      const [beta] = await tx.insert(colleges).values({ name: 'Beta Test College', status: 'verified', siteHost: 'betatest.edu.in', website: 'https://betatest.edu.in', branchId: b.id }).returning()
      await throws(tx, 'staff-made login needs the tick', () => createContact(nobody, { collegeId: beta.id, type: 'hod', name: 'Beta HOD', phone: '9876512345', email: 'hod@betatest.example' }, tx), /Forbidden/)
      const made = await createContact(ho, { collegeId: beta.id, type: 'hod', name: 'Beta HOD', phone: '9876512345', email: 'hod@betatest.example' }, tx)
      const [madeU] = await tx.select().from(users).where(eq(users.email, 'hod@betatest.example'))
      check('staff-made login: active, password shown once, must change it', madeU.isActive && madeU.mustChangePassword && await verifyPassword(madeU.passwordHash, made.password))
      const betaC = (await contactOf(madeU.id, tx))!
      const me = (await contactOf(asha.id, tx))!

      // ---- bookings --------------------------------------------------------------------------------------------------------
      const d1 = future(30), d2 = future(31), d3 = future(32)
      const draft = await saveBooking(me, null, booking(d1) as never, true, tx)
      check('a draft is kept, with its booking number', draft.status === 'draft' && /^CC-\d{2}-\d{6}$/.test(draft.bookingNo))
      check('staff do not see drafts', !(await listBookings(ho, {}, tx)).some((x) => x.id === draft.id))
      const sent = await saveBooking(me, draft.id, booking(d1) as never, false, tx)
      check('sent from the draft: same number, now submitted', sent.bookingNo === draft.bookingNo && sent.status === 'submitted')
      await throws(tx, 'once sent it cannot be edited', () => saveBooking(me, draft.id, booking(d2) as never, false, tx), /Only a draft/)
      await throws(tx, 'a past date is refused', () => saveBooking(me, null, booking(future(-3)) as never, false, tx), /passed/)
      await throws(tx, 'another college cannot touch this booking', () => cancelBooking(betaC, draft.id, tx), /not found/)
      await throws(tx, 'another college cannot give feedback on it', () => submitFeedback(betaC, draft.id, { overall: 5, content: 5, speaker: 5, interactive: 5, wouldRepeat: true }, tx), /not found/)

      await throws(tx, 'approving needs the tick', () => decideBooking(nobody, draft.id, { action: 'approve' }, tx), /Forbidden/)
      await throws(tx, 'rejecting needs a reason', () => decideBooking(ho, draft.id, { action: 'reject' }, tx), /why/)
      await decideBooking(ho, draft.id, { action: 'review' }, tx)
      const ok1 = await decideBooking(ho, draft.id, { action: 'confirm', date: d1, time: 'morning', branchId: a.id, assignedTo: trainer.id }, tx)
      check('confirmed: the college gets a notice', !!ok1.notice && /confirmed/.test(ok1.notice.title))
      const portal = (await portalData(asha.id, tx))!
      check('the portal shows it confirmed, with its team', portal.bookings.find((x) => x.id === draft.id)?.status === 'confirmed' && portal.bookings.find((x) => x.id === draft.id)?.assigned === 'Trainer One')
      check('the portal shows the notice', portal.notices.some((n) => /confirmed/.test(n.title) && n.isNew))
      const other = await saveBooking(betaC, null, booking(d1, { preferredTime: 'morning' }) as never, false, tx)
      await throws(tx, 'the same person cannot be in two places in one slot', () => decideBooking(ho, other.id, { action: 'confirm', date: d1, time: 'full_day', assignedTo: trainer.id }, tx), /already on another/)
      const afternoon = await decideBooking(ho, other.id, { action: 'approve', date: d1, time: 'afternoon', assignedTo: trainer.id }, tx)
      check('the same person, another slot of the day: fine', !!afternoon.notice)
      const third = await saveBooking(betaC, null, booking(d1) as never, false, tx)
      await decideBooking(ho, third.id, { action: 'approve', date: d1, time: 'morning' }, tx)
      await throws(tx, 'once the day is full a new request is refused', () => saveBooking(betaC, null, booking(d1) as never, false, tx), /fully booked/)
      const calA = await collegeCalendar(alpha.id, d1.slice(0, 7), tx)
      check('the college calendar: its own booking shows as its own', calA[d1]?.state === 'mine')
      const calNew = await collegeCalendar((await tx.insert(colleges).values({ name: 'Gamma Test College', status: 'verified' }).returning())[0].id, d1.slice(0, 7), tx)
      check('another college sees the day only as full, and not who booked it', calNew[d1]?.state === 'full' && !calNew[d1]?.label)
      await setBlockedDate(ho, d2, 'Institute holiday', tx)
      await throws(tx, 'a closed date is refused', () => saveBooking(me, null, booking(d2) as never, false, tx), /closed/)
      const calClosed = await collegeCalendar(alpha.id, d2.slice(0, 7), tx)
      check('colleges see a closed date as not available, without the reason', calClosed[d2]?.state === 'full' && !JSON.stringify(calClosed[d2]).includes('holiday'))
      await throws(tx, 'closing dates needs the tick', () => setBlockedDate(nobody, d3, 'x y', tx), /Forbidden/)
      check('the master calendar shows the colleges and the closed date', (await masterCalendar(ho, d1.slice(0, 7), tx)).bookings.some((x) => x.college === 'Beta Test College') && (await masterCalendar(ho, d2.slice(0, 7), tx)).closed.some((c) => c.reason === 'Institute holiday'))

      await requestReschedule(me, draft.id, { date: d3, reason: 'Exams moved' }, tx)
      check('asking to move keeps the old slot', (await listBookings(ho, {}, tx)).find((x) => x.id === draft.id)?.status === 'reschedule_requested' && (await collegeCalendar(alpha.id, d1.slice(0, 7), tx))[d1]?.state === 'mine')
      await decideBooking(ho, draft.id, { action: 'reschedule' }, tx)
      const moved = (await listBookings(ho, {}, tx)).find((x) => x.id === draft.id)!
      check('accepted: it moves to the date they asked for', moved.confirmedDate === d3 && moved.status === 'confirmed' && !moved.rescheduleDate)

      await throws(tx, 'feedback waits until it is done', () => submitFeedback(me, draft.id, { overall: 5, content: 5, speaker: 5, interactive: 5, wouldRepeat: true }, tx), /completed/)

      // ---- a booking runs as a seminar; the quiz takers become college leads -----------------------------------------------------
      await as(tx, ho)
      const evId = await runAsSeminar(tx, ho, draft.id)
      check('running it twice gives the same seminar', (await runAsSeminar(tx, ho, draft.id)) === evId)
      await tx.update(events).set({ hasQuiz: true, passPercent: 50, quiz: [{ q: 'Two plus two?', options: ['3', '4'], answer: 1 }, { q: 'Capital of Punjab?', options: ['Chandigarh', 'Delhi'], answer: 0 }], certificate: false }).where(eq(events.id, evId))
      const [ev] = await tx.select().from(events).where(eq(events.id, evId))
      check('the seminar is for the college, in the booking’s branch, and makes college leads', ev.collegeId === alpha.id && ev.branchId === a.id && ev.collegeLeads)
      await owner(tx)
      await joinEventIn(tx, ev.token, { name: 'Passing Student', email: 'pass@student.example', mobile: '9812300001', organisation: 'Typed Anything', answers: [1, 0] }, null)
      await joinEventIn(tx, ev.token, { name: 'Failing Student', email: 'fail@student.example', mobile: '9812300002', answers: [0, 1] }, null)
      await joinEventIn(tx, ev.token, { name: 'No Mobile Student', email: 'nomob@student.example', mobile: '123', answers: [1, 1] }, null).catch(() => null)
      const leads = await tx.select().from(collegeLeads).where(eq(collegeLeads.eventId, evId))
      const pass = leads.find((l) => l.name === 'Passing Student')!, fail = leads.find((l) => l.name === 'Failing Student')!
      check('quiz takers become college leads with their score and result', pass?.quizScore === 2 && pass.quizTotal === 2 && pass.quizPassed === true && fail?.quizScore === 0 && fail.quizPassed === false && pass.source === 'quiz')
      check('they carry the event’s college and site, whatever they typed', pass.collegeName === 'Alpha Test College' && pass.siteHost === 'alphatest.edu.in')
      check('they are placed in the event’s branch as a Lead', pass.branchId === a.id && pass.matchedBy === 'event' && !!pass.enquiryId)
      const [enq] = await tx.select().from(enquiries).where(eq(enquiries.id, pass.enquiryId!))
      const [src] = await tx.select({ value: lookups.value }).from(lookups).where(eq(lookups.id, enq.sourceId!))
      check('as a Lead: source College, the college and its site shown, not sent a thank-you as a website form', src.value === 'College' && enq.collegeName === 'Alpha Test College' && enq.sourceUrl === 'https://alphatest.edu.in' && !enq.visited)
      await as(tx, mgrA)
      const onLeads = await listEnquiries(tx, mgrA, { q: pass.phoneNorm!, limit: 10 } as never)
      check('both sides: it is on the branch’s Leads list with college and site', ((onLeads as unknown as { rows?: { collegeName: string | null; sourceUrl: string | null }[] }).rows ?? (onLeads as unknown as { collegeName: string | null; sourceUrl: string | null }[])).some((r) => r.collegeName === 'Alpha Test College' && r.sourceUrl === 'https://alphatest.edu.in'))
      const seen = await listCollegeLeads(tx, mgrA, { quiz: 'passed' })
      check('both sides: and on College Leads, filtered by quiz result', seen.rows.some((r) => r.name === 'Passing Student' && r.quizScore === 2 && r.enquiryNo === enq.enquiryNo) && !seen.rows.some((r) => r.name === 'Failing Student'))
      await as(tx, mgrB)
      check('another branch sees none of them (database)', (await listCollegeLeads(tx, mgrB, {})).rows.every((r) => r.name !== 'Passing Student'))
      await throws(tx, 'without the tick College Leads is closed', () => listCollegeLeads(tx, nobody), /Forbidden/)
      await owner(tx)

      const [closed] = await tx.insert(events).values({ kind: 'seminar', title: 'Older Seminar', startsAt: new Date(), token: 'campus-old-token', branchId: a.id, collegeLeads: false }).returning()
      const [oldP] = await tx.insert(eventParticipants).values({ eventId: closed.id, branchId: a.id, name: 'Earlier Person', email: 'earlier@student.example', mobile: '9812300009', organisation: 'Beta Test College', hash: 'c'.repeat(32) }).returning()
      await as(tx, ho)
      const brought = await collegeLeadsFromEvent(tx, ho, closed.id)
      const again = await collegeLeadsFromEvent(tx, ho, closed.id)
      const [earlier] = await tx.select().from(collegeLeads).where(eq(collegeLeads.participantId, oldP.id))
      check('those who signed up before come in once, matched to the college they named', brought.added === 1 && again.added === 0 && earlier.collegeId === beta.id)
      await owner(tx)

      // ---- Add site -------------------------------------------------------------------------------------------------------------
      await as(tx, ho)
      await addCollegeLead(tx, ho, { name: 'Waiting Person', phone: '9812300010', collegeName: 'Delta Named College' })
      const [dl] = await tx.select().from(collegeLeads).where(eq(collegeLeads.phoneNorm, '9812300010'))
      check('a lead for a college not on the list keeps its name and waits', dl.collegeName === 'Delta Named College' && !dl.collegeId && !dl.branchId)
      await throws(tx, 'the same number and college twice is refused', () => addCollegeLead(tx, ho, { name: 'Waiting Person', phone: '9812300010', collegeName: 'Delta Named College' }), /already/)
      const site = await saveCollegeSite(tx, ho, null, { name: 'Delta Named College', website: 'https://www.deltanamed.ac.in/admissions', branchId: a.id })
      const [dl2] = await tx.select().from(collegeLeads).where(eq(collegeLeads.id, dl.id))
      check('Add site: leads that named it join it and go to its branch', site.claimed === 1 && dl2.collegeId === site.id && dl2.siteHost === 'deltanamed.ac.in' && dl2.branchId === a.id && !!dl2.enquiryId)
      const [dlEnq] = await tx.select().from(enquiries).where(eq(enquiries.id, dl2.enquiryId!))
      check('Add site: the site shows on the Lead too', dlEnq.sourceUrl === 'https://deltanamed.ac.in' && dlEnq.collegeName === 'Delta Named College')
      await throws(tx, 'a site already taken is refused', () => saveCollegeSite(tx, ho, null, { name: 'Copy College', website: 'deltanamed.ac.in' }), /already the site/)
      await saveCollegeSite(tx, ho, site.id, { name: 'Delta Named College', website: 'deltanew.ac.in', branchId: a.id })
      check('a changed site follows on the lead and on Leads', (await tx.select().from(collegeLeads).where(eq(collegeLeads.id, dl.id)))[0].siteHost === 'deltanew.ac.in' && (await tx.select().from(enquiries).where(eq(enquiries.id, dl2.enquiryId!)))[0].sourceUrl === 'https://deltanew.ac.in')
      await as(tx, mgrB)
      await throws(tx, 'a branch cannot change another branch’s college', () => saveCollegeSite(tx, mgrB, site.id, { name: 'Hacked', website: '' }), /head office/)
      await as(tx, ho)
      await addCollegeLead(tx, ho, { name: 'To Send', phone: '9812300011', collegeName: 'Nowhere Specific College' })
      const [ts] = await tx.select().from(collegeLeads).where(eq(collegeLeads.phoneNorm, '9812300011'))
      await throws(tx, 'sending on needs the head-office tick', () => assignCollegeLead(tx, mgrA, { id: ts.id, branchId: a.id }), /Forbidden/)
      const sentOn = await assignCollegeLead(tx, ho, { id: ts.id, branchId: a.id })
      check('head office sends a waiting lead on', sentOn.placed)
      await throws(tx, 'a Lead’s college lead cannot be deleted here', () => deleteCollegeLead(tx, ho, ts.id), /already a lead/)
      await addCollegeLead(tx, ho, { name: 'No Number', collegeName: 'Nowhere Specific College' })
      const [nn] = await tx.select().from(collegeLeads).where(eq(collegeLeads.name, 'No Number'))
      await throws(tx, 'without a mobile it cannot be sent on', () => assignCollegeLead(tx, ho, { id: nn.id, branchId: a.id }), /mobile/)
      await deleteCollegeLead(tx, ho, nn.id)
      await owner(tx)

      // ---- profile, messages, documents, placement, completion -----------------------------------------------------------------
      const res = await updateProfile(me, { me: { name: 'Asha K', phone: '9876500111', designation: 'Senior TPO' }, college: { name: 'Alpha Test College Renamed', website: 'alphatest.edu.in', city: 'Nowhereville', state: null } }, tx)
      check('own details change at once, the college’s wait', res.waiting && (await contactOf(asha.id, tx))!.name === 'Asha K' && (await tx.select().from(colleges).where(eq(colleges.id, alpha.id)))[0].name === 'Alpha Test College')
      await throws(tx, 'applying changes needs the tick', () => decideCollegeChanges(nobody, alpha.id, true, tx), /Forbidden/)
      await decideCollegeChanges(ho, alpha.id, true, tx)
      check('applied: the college and its leads carry the new name', (await tx.select().from(colleges).where(eq(colleges.id, alpha.id)))[0].name === 'Alpha Test College Renamed' && (await tx.select().from(collegeLeads).where(eq(collegeLeads.id, pass.id)))[0].collegeName === 'Alpha Test College Renamed')
      await sendMessage(me, { kind: 'support', subject: 'Need the brochure', body: 'Please share it.' }, tx)
      const msgId = (await portalData(asha.id, tx))!.messages[0].id
      await throws(tx, 'answering needs the tick', () => replyMessage(nobody, msgId, 'Sure', tx), /Forbidden/)
      await replyMessage(ho, msgId, 'Sent to you', tx)
      check('the answer reaches the portal', (await portalData(asha.id, tx))!.messages[0].reply === 'Sent to you')
      check('another college sees none of that', !(await portalData(madeU.id, tx))!.messages.some((m) => m.id === msgId) && !(await portalData(madeU.id, tx))!.bookings.some((x) => x.id === draft.id))
      const png = Buffer.from('89504e470d0a1a0a', 'hex')
      const docA = await addDocument(ho, { title: 'Alpha report', kind: 'report', collegeId: alpha.id }, { fileName: 'r.png', mime: 'image/png', bytes: png }, tx)
      const docAll = await addDocument(ho, { title: 'Brochure', kind: 'brochure' }, { fileName: 'b.png', mime: 'image/png', bytes: png }, tx)
      const asContact: Actor = { userId: asha.id, role: 'campus_contact', roles: ['campus_contact'], perms: [], branchId: null }
      check('a college’s document: its own contact yes, another college no; a brochure for every college: both', !!(await documentFile({ actor: asContact, contact: me }, docA, tx)) && !(await documentFile({ actor: asContact, contact: betaC }, docA, tx)) && !!(await documentFile({ actor: asContact, contact: betaC }, docAll, tx)))
      check('a contact with a staff-looking login still gets no staff access to documents', !(await documentFile({ actor: { ...asContact, perms: ALL_PERMS }, contact: betaC }, docA, tx)))
      const drive = await saveDrive(ho, null, { collegeId: beta.id, company: 'Acme Test Corp', jobRole: 'Engineer', ctc: '6 LPA', deadline: future(20) }, tx)
      check('a drive for one college shows only to it', (await portalData(madeU.id, tx))!.drives.some((x) => x.id === drive) && !(await portalData(asha.id, tx))!.drives.some((x) => x.id === drive))
      await as(tx, ho)
      const driveEv = await driveRegistrationLink(tx, ho, drive)
      check('its registration link is an event, once', (await driveRegistrationLink(tx, ho, drive)) === driveEv)
      await createEvent(tx, ho, { kind: 'seminar', title: 'No College Seminar', startsAt: new Date().toISOString(), mode: 'offline', askMobile: true, askOrg: true, hasQuiz: false, quiz: [], passPercent: 60, certificate: false, certFor: 'all' })
      await owner(tx)

      await throws(tx, 'marking done needs the tick', () => decideBooking(nobody, draft.id, { action: 'complete' }, tx), /Forbidden/)
      await decideBooking(ho, draft.id, { action: 'complete', attended: 120 }, tx)
      await submitFeedback(me, draft.id, { overall: 5, content: 4, speaker: 5, interactive: 4, wouldRepeat: true, suggestions: 'More labs' }, tx)
      await throws(tx, 'feedback only once', () => submitFeedback(me, draft.id, { overall: 1, content: 1, speaker: 1, interactive: 1, wouldRepeat: false }, tx), /already given/)
      const row = (await listColleges(ho, tx)).find((c) => c.id === alpha.id)!
      check('the partnership score counts activities, students, ratings and steadiness', row.completed === 1 && row.students === 120 && row.rating === 5 && row.score === 10 + 6 + 20 + 3, String(row.score))
      check('the attendance sheet: its own college yes, another no', (await attendanceSheet({ actor: asContact, contact: me }, draft.id, tx))?.rows.length === 2 && !(await attendanceSheet({ actor: asContact, contact: betaC }, draft.id, tx)))
      const rep = await campusReports(ho, tx)
      check('reports add up', rep.activity.some((x) => x.activity === 'technical_seminar') && Number(rep.leads.quiz) >= 2 && Number(rep.leads.passed) >= 1)

      // ---- messages, and the seminar going with its booking ----------------------------------------------------------------
      const dIn = future(70)
      const flow = await saveBooking(me, null, booking(dIn) as never, false, tx)
      check('a request is acknowledged to the college and announced to head office', !!flow.notice?.title.includes(flow.bookingNo) && !!flow.staff?.title.includes('New booking request'))
      check('a draft tells nobody', (await saveBooking(me, null, booking(future(71)) as never, true, tx)).notice === null)
      check('the bell shows it to those who can answer, and nobody else', (await campusAlerts(ho, tx)).some((x) => x.href.endsWith('tab=bookings') && x.count > 0) && (await campusAlerts(nobody, tx)).length === 0)
      await decideBooking(ho, flow.id, { action: 'confirm', date: dIn, time: 'morning', branchId: a.id }, tx)
      await as(tx, ho)
      const flowEvent = await runAsSeminar(tx, ho, flow.id)
      await owner(tx)
      const dMoved = future(72)
      await decideBooking(ho, flow.id, { action: 'reschedule', date: dMoved, time: 'afternoon' }, tx)
      const [movedEv] = await tx.select().from(events).where(eq(events.id, flowEvent))
      check('moving a booking moves its seminar to the new date and time', movedEv.startsAt.toISOString() === new Date(`${dMoved}T14:00:00+05:30`).toISOString())
      const askedMove = await requestReschedule(me, flow.id, { date: future(73), reason: 'Exams that week' }, tx)
      check('asking for a new date is acknowledged and announced', !!askedMove.notice.title && askedMove.staff.details.includes('Exams that week'))
      await decideBooking(ho, flow.id, { action: 'reopen' }, tx)
      const gone = await cancelBooking(me, flow.id, tx)
      const [closedEv] = await tx.select().from(events).where(eq(events.id, flowEvent))
      check('a college cancelling tells head office, and its seminar stops taking sign-ups', !!gone.staff?.details.includes('stopped taking sign-ups') && !!closedEv.closesAt && closedEv.closesAt.getTime() <= Date.now())

      // ---- a college's own page, and the calendar ----------------------------------------------------------------------------------
      const page = (await collegeDetail(ho, me.collegeId, tx))!
      check('its page holds its people, bookings and seminars', page.contacts.some((x) => x.id === me.id) && page.bookings.some((b) => b.id === flow.id) && page.seminars.some((s) => s.id === flowEvent))
      check('a cancelled booking’s seminar shows as closed on it', page.seminars.find((s) => s.id === flowEvent)?.open === false)
      const otherPage = (await collegeDetail(ho, beta.id, tx))!
      check('and nothing of another college', !otherPage.contacts.some((x) => x.id === me.id) && !otherPage.bookings.some((b) => b.id === flow.id) && !otherPage.seminars.some((s) => s.id === flowEvent))
      check('no such college: nothing, not an error', (await collegeDetail(ho, 'not-an-id', tx)) === null && (await collegeDetail(ho, '00000000-0000-4000-8000-000000000000', tx)) === null)
      await throws(tx, 'without the tick the page is closed', () => collegeDetail(nobody, me.collegeId, tx), /Forbidden/)
      const cal = await masterCalendar(ho, dMoved.slice(0, 7), tx)
      check('the calendar has seminars apart from bookings, on their own day', cal.seminars.some((s) => s.id === flowEvent && s.day === dMoved))

      // ---- reminders ----------------------------------------------------------------------------------------------------------
      const dSoon = future(1)
      await tx.execute(sql`delete from campus_blocked_dates where day = ${dSoon}::date`)
      const soon = await saveBooking(me, null, booking(dSoon) as never, false, tx)
      await decideBooking(ho, soon.id, { action: 'confirm', date: dSoon, time: 'morning', assignedTo: trainer.id }, tx)
      const first = await campusRemindersDue(tx)
      const mine = first.filter((x) => x.title.includes(soon.bookingNo))
      check('the day before: one reminder to the college, and its trainer hears too', mine.length === 1 && mine[0].title.includes('tomorrow') && mine[0].trainer?.email === trainer.email)
      check('run again the same day it is not sent twice', !(await campusRemindersDue(tx)).some((x) => x.title.includes(soon.bookingNo)))
      await tx.update(campusBookings).set({ status: 'completed', completedAt: new Date(Date.now() - 3 * 86400_000) }).where(eq(campusBookings.id, soon.id))
      const nudge = (await campusRemindersDue(tx)).filter((x) => x.title.includes(soon.bookingNo))
      check('three days after, with no feedback: asked once', nudge.length === 1 && nudge[0].title.includes('feedback') && nudge[0].trainer === null)

      // ---- the approval e-mail -------------------------------------------------------------------------------------------------
      const ok = await approvedMail({ name: 'Dr. Asha Kaur', email: 'asha@alphatest.example', college: 'Alpha Test College', manager: { name: 'Ravi', phone: '9000000000', email: null } }, 'https://panel.example')
      check('approved: says so, with the login e-mail, the sign-in button, the first steps and their contact', /^Approved/.test(ok.subject) && ok.body.includes('Dear Dr. Asha Kaur,') && ok.body.includes('E-mail: asha@alphatest.example') && ok.body.includes('https://panel.example/login') && ok.body.includes('Book an Activity') && ok.body.includes('Ravi, 9000000000'))
      check('approved: the college guide goes with it as a PDF', ok.attachments.length === 1 && ok.attachments[0].filename.endsWith('.pdf') && ok.attachments[0].content.subarray(0, 4).toString() === '%PDF' && ok.attachments[0].content.length < 5_000_000)
      // really sent, to a mail server on this computer that goes nowhere
      const got: string[] = []
      const server = createServer((c) => {
        let data = false
        c.write('220 test\r\n')
        c.on('data', (b) => {
          const s = b.toString()
          if (data) { got.push(s); if (got.join('').endsWith('\r\n.\r\n')) { data = false; c.write('250 ok\r\n') } return }
          if (/^(EHLO|HELO)/i.test(s)) c.write('250-test\r\n250 AUTH PLAIN\r\n')
          else if (/^AUTH/i.test(s)) c.write('235 ok\r\n')
          else if (/^DATA/i.test(s)) { data = true; c.write('354 go\r\n') }
          else if (/^QUIT/i.test(s)) c.end('221 bye\r\n')
          else c.write('250 ok\r\n')
        })
      })
      await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
      const port = (server.address() as AddressInfo).port
      const mailed = await smtp({ host: '127.0.0.1', port, security: 'none', user: 'u', fromAddress: 'from@techcadd.example' } as never, 'p').send({ channel: 'email', to: 'asha@alphatest.example', template: 'campus_approved', ...ok })
      server.close()
      const raw = got.join('')
      check('and the file really travels in the e-mail', mailed.ok && raw.includes('Campus Connect - College Guide.pdf') && raw.includes('application/pdf') && raw.includes('JVBERi0'), JSON.stringify(mailed).slice(0, 200))
      const second = await decideContact(ho, ashaC.id, 'approve', null, tx)
      check('approving someone already active sends nothing again', second.firstApproval === false)

      await decideContact(ho, ashaC.id, 'block', 'Left the college', tx)
      check('blocked: login off and the portal closed', !(await tx.select().from(users).where(eq(users.id, asha.id)))[0].isActive && (await portalData(asha.id, tx)) === null)

      // ---- deleting a college ---------------------------------------------------------------------------------------------------
      await campusSignup(signup('spam@spamtest.example', { collegeName: 'Spam Test College', website: 'spamtest.example' }) as never, tx)
      const [spamU] = await tx.select().from(users).where(eq(users.email, 'spam@spamtest.example'))
      const spamC = (await contactOf(spamU.id, tx))!
      await throws(tx, 'without its tick nobody deletes a college', () => deleteCollege(mgrA, spamC.collegeId, tx), /Forbidden/)
      await throws(tx, 'one with completed activities is refused, with what to do', () => deleteCollege(ho, alpha.id, tx), /completed activities.*block it/)
      await decideContact(ho, spamC.id, 'approve', null, tx)
      await throws(tx, 'one with an active login is refused', () => deleteCollege(ho, spamC.collegeId, tx), /active login/)
      await decideContact(ho, spamC.id, 'reject', 'Spam', tx)
      await as(tx, ho)
      const kept = await tx.select({ n: sql<number>`count(*)::int` }).from(collegeLeads).where(eq(collegeLeads.collegeId, spamC.collegeId))
      check('there is a lead from its sign-up', kept[0].n === 1)
      const removed = await deleteCollege(ho, spamC.collegeId, tx)
      const [spamGone] = await tx.select().from(colleges).where(eq(colleges.id, spamC.collegeId))
      const [spamUser] = await tx.select().from(users).where(eq(users.id, spamU.id))
      check('deleted: the college, its login off, its sign-up lead gone', removed.name === 'Spam Test College' && !spamGone && !!spamUser.deletedAt && !spamUser.isActive && (await tx.select().from(collegeLeads).where(eq(collegeLeads.email, 'spam@spamtest.example'))).length === 0)
      await owner(tx)
      await campusSignup(signup('spam@spamtest.example', { collegeName: 'Spam Test College', website: 'spamtest.example' }) as never, tx)
      check('and that e-mail can sign up again', (await tx.select().from(users).where(and(eq(users.email, 'spam@spamtest.example'), eq(users.isActive, false)))).length === 1)

      // ---- the database itself ------------------------------------------------------------------------------------------------
      await as(tx, nobody)
      check('staff without the ticks read no contacts or bookings (database)', (await tx.execute(sql`select 1 from campus_contacts`)).rows.length === 0 && (await tx.execute(sql`select 1 from campus_bookings`)).rows.length === 0)
      void campusContacts
      throw new Rollback()
    })
  } catch (e) {
    if (!(e instanceof Rollback)) throw e
  }
  console.log(failed ? `\n${failed} FAILED` : '\nALL PASSED')
  await pool.end()
  process.exit(failed ? 1 : 0)
}
main().catch(async (e) => { console.error(e); await pool.end().catch(() => {}); process.exit(1) })
