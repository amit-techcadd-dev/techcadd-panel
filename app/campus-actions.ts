'use server'
// Campus Connect and College Leads (modules/campus, modules/college-leads): staff actions, the portal's own (checked against
// the signed-in contact and their college), and the open sign-up (no sign-in: limited per address, checks everything itself).
import { revalidatePath } from 'next/cache'
import { headers } from 'next/headers'
import { after } from 'next/server'
import { appOrigin } from '@/lib/app-url'
import { getActor } from '@/lib/auth/current'
import { assertCan } from '@/lib/auth/permissions'
import { clientIpFrom } from '@/lib/client-ip'
import { getConfig, saveConfig } from '@/lib/config/store'
import { withSystem, withTenant } from '@/lib/db/withTenant'
import { audit } from '@/lib/audit'
import { userMessage } from '@/lib/errors'
import { log } from '@/lib/log'
import { mailButton } from '@/lib/notify/layout'
import { providerFor } from '@/lib/notify/providers'
import { underLimit } from '@/lib/redis'
import { sql } from 'drizzle-orm'
import {
  campusSignup, cancelBooking, collegeCalendar, contactOf, createContact, decideBooking, decideCollegeChanges, decideContact, deleteDocument, deleteNotice, driveRegistrationLink, markNoticesSeen, masterCalendar, postNotice, replyMessage, requestReschedule, resetContactPassword, runAsSeminar, saveBooking, saveCollege, saveDrive, saveProgramme, sendMessage, setBlockedDate, setCollegeBlocked, submitFeedback, updateProfile,
  type BookingInput, type CollegeInput, type ContactInput, type DriveInput, type FeedbackInput, type ProgrammeInput, type SignupExisting, type SignupInput,
} from '@/modules/campus/service'
import { signupProblems, type SignupField } from '@/modules/campus/signup-rules'
import { addCollegeLead, assignCollegeLead, collegeLeadsFromEvent, deleteCollegeLead, editCollegeLead, listCollegeLeads, saveCollegeSite, type CollegeLeadInput, type SiteInput } from '@/modules/college-leads/service'
import { fillTemplate, resolveTemplate } from '@/modules/templates/service'

type Result<T = undefined> = { ok: true; data?: T } | { ok: false; error: string }
async function run<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try { return { ok: true, data: await fn() } } catch (e) {
    const zod = (e as { issues?: { message: string }[] }).issues
    return { ok: false, error: zod?.[0]?.message ?? userMessage(e, 'Something went wrong. Please try again.', 'action.error') }
  }
}
/** How a mail greets someone: their first name, or all of it when it opens with a title ("Dr. A. K. Sharma"). */
const greetingName = (name: string) => { const first = name.trim().split(/\s+/)[0]; return /[.()]/.test(first) ? name.trim() : first }
const fresh = () => { revalidatePath('/campus-connect', 'layout'); revalidatePath('/campus'); revalidatePath('/college-leads') }

/** E-mails, after the response, every active contact of a college (none: of every college). Best effort: the portal shows it anyway. */
async function mailCollege(collegeId: string | null, notice: { title: string; body: string }) {
  const origin = await appOrigin()
  after(async () => {
    try {
      const mail = await providerFor('email', null)
      if (!mail) return
      const { to, t } = await withSystem(async (tx) => ({
        to: (await tx.execute<{ email: string; name: string; college: string }>(sql`select k.email, k.name, c.name as college from campus_contacts k join colleges c on c.id = k.college_id where k.status = 'active' and (${collegeId}::uuid is null or k.college_id = ${collegeId}::uuid) limit 2000`)).rows,
        t: await resolveTemplate(tx, 'campus_notice_email', null),
      }))
      for (const k of to) {
        const vars = { first_name: greetingName(k.name), name: k.name, college: k.college, title: notice.title, details: notice.body, portal_link: mailButton('Open Campus Connect', `${origin}/campus`) }
        await mail.send({ channel: 'email', to: k.email, template: 'campus_notice', subject: fillTemplate(t.subject, vars), body: fillTemplate(t.body, vars) })
      }
    } catch (e) {
      log.warn('campus.mail_failed', { error: e instanceof Error ? e.message : String(e) })
    }
  })
}

/** Tells someone their account is ready (or was turned down). */
async function mailAccount(c: { name: string; email: string }, ready: boolean, reason?: string | null) {
  const origin = await appOrigin()
  after(async () => {
    try {
      const mail = await providerFor('email', null)
      if (!mail) return
      const t = await withSystem((tx) => resolveTemplate(tx, 'campus_account_email', null))
      const vars = { first_name: greetingName(c.name), name: c.name, status_line: ready ? 'Your Campus Connect account is verified: you can sign in with the e-mail and password you chose.' : `We could not verify your Campus Connect account${reason ? `: ${reason}` : '.'}`, login_link: ready ? mailButton('Sign in', `${origin}/login`) : '' }
      await mail.send({ channel: 'email', to: c.email, template: 'campus_account', subject: fillTemplate(t.subject, vars), body: fillTemplate(t.body, vars) })
    } catch (e) {
      log.warn('campus.account_mail_failed', { error: e instanceof Error ? e.message : String(e) })
    }
  })
}

// ---- the open sign-up link -------------------------------------------------------------------------------------------
export async function campusSignupAction(input: SignupInput & { leaveEmpty?: string }): Promise<{ ok: true } | { ok: false; error: string; field?: SignupField }> {
  // a field people never see: only a robot fills it. It is told what everyone is told, and nothing is made.
  if (input.leaveEmpty) return { ok: true }
  const { leaveEmpty: _t, ...data } = input
  // a mistake in the form is not a sign-up: only what could be made counts towards the limits
  const [problem] = Object.entries(signupProblems(data))
  if (problem) return { ok: false, field: problem[0] as SignupField, error: problem[1] }
  const ip = clientIpFrom(await headers()) ?? 'unknown'
  const who = ip.includes(':') ? ip.split(':').slice(0, 4).join(':') : ip
  if (!(await underLimit(`campus-signup:${who}`, 10, 3600))) return { ok: false, error: 'Too many sign-ups from this connection: please try again later' }
  if (!(await underLimit('campus-signup-all', 300, 3600))) return { ok: false, error: 'Too many sign-ups right now: please try again later' }
  const r = await run(() => campusSignup(data))
  if (!r.ok) return r
  revalidatePath('/campus-connect', 'layout')
  // the page must not say an e-mail is taken, so the e-mail's owner is told by mail (at most twice a day, so this cannot flood anyone)
  const known = r.data!.existing
  if (known && await underLimit(`campus-signup-known:${known.email}`, 2, 86400)) await mailKnownSignup(known)
  return { ok: true }
}

/** Someone signed up with an e-mail that already has a login, or a request waiting: tell that e-mail what stands. */
async function mailKnownSignup(k: SignupExisting) {
  const origin = await appOrigin()
  after(async () => {
    try {
      const mail = await providerFor('email', null)
      if (!mail) return
      const t = await withSystem((tx) => resolveTemplate(tx, 'campus_account_email', null))
      const status_line = k.state === 'waiting'
        ? 'A Campus Connect sign-up was sent again with this e-mail. Your first request is still waiting to be verified, and we will e-mail you when your login is ready.'
        : 'A Campus Connect sign-up was sent with this e-mail, but it already has a login, so nothing was changed. Sign in with your password, or use Forgot Password. If this was not you, you need do nothing.'
      const vars = { first_name: greetingName(k.name), name: k.name, status_line, login_link: k.state === 'has_login' ? mailButton('Sign in', `${origin}/login`) : '' }
      await mail.send({ channel: 'email', to: k.email, template: 'campus_account', subject: fillTemplate(t.subject, vars), body: fillTemplate(t.body, vars) })
    } catch (e) {
      log.warn('campus.known_signup_mail_failed', { error: e instanceof Error ? e.message : String(e) })
    }
  })
}

// ---- staff: accounts, colleges -----------------------------------------------------------------------------------------
export async function createContactAction(input: ContactInput) {
  const { actor } = await getActor()
  const r = await run(() => createContact(actor, input)); if (r.ok) fresh(); return r
}
export async function decideContactAction(id: string, action: 'approve' | 'reject' | 'block', reason?: string) {
  const { actor } = await getActor()
  const r = await run(() => decideContact(actor, id, action, reason))
  if (r.ok) {
    fresh()
    if (r.data!.firstApproval) await mailAccount(r.data!, true)
    else if (action === 'reject') await mailAccount(r.data!, false, reason)
  }
  return r
}
export async function resetContactPasswordAction(id: string) {
  const { actor } = await getActor()
  return run(() => resetContactPassword(actor, id))
}
export async function saveCollegeAction(id: string | null, input: CollegeInput & { branchId?: string | null; managerId?: string | null }) {
  const { actor } = await getActor()
  const r = await run(() => saveCollege(actor, id, input)); if (r.ok) fresh(); return r
}
export async function decideCollegeChangesAction(id: string, apply: boolean) {
  const { actor } = await getActor()
  const r = await run(() => decideCollegeChanges(actor, id, apply)); if (r.ok) fresh(); return r
}
export async function setCollegeBlockedAction(id: string, blocked: boolean) {
  const { actor } = await getActor()
  const r = await run(() => setCollegeBlocked(actor, id, blocked)); if (r.ok) fresh(); return r
}

// ---- staff: bookings, calendar -----------------------------------------------------------------------------------------
export async function decideBookingAction(id: string, input: Parameters<typeof decideBooking>[2]) {
  const { actor } = await getActor()
  const r = await run(() => decideBooking(actor, id, input))
  if (r.ok) { fresh(); if (r.data!.notice) await mailCollege(r.data!.collegeId, r.data!.notice) }
  return r
}
export async function runAsSeminarAction(id: string) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => runAsSeminar(tx, actor, id)))
  if (r.ok) { fresh(); revalidatePath('/events', 'layout') }
  return r
}
export async function masterCalendarAction(month: string) {
  const { actor } = await getActor()
  return run(() => masterCalendar(actor, month))
}
export async function setBlockedDateAction(day: string, reason: string | null) {
  const { actor } = await getActor()
  const r = await run(() => setBlockedDate(actor, day, reason)); if (r.ok) fresh(); return r
}
export async function setDailyCapacityAction(capacity: number): Promise<Result> {
  const { actor } = await getActor()
  return run(async () => {
    assertCan(actor, 'plan', 'campus')
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 50) throw new Error('Enter how many activities a day, from 1 to 50')
    const before = (await getConfig('campus')).config.dailyCapacity
    await saveConfig('campus', { dailyCapacity: capacity }, {}, actor.userId)
    await withSystem((tx) => audit(tx, actor, { action: 'update', entity: 'setting', before: { campusDailyCapacity: before }, after: { campusDailyCapacity: capacity } }))
    fresh()
    return undefined
  })
}

// ---- staff: placement, catalogue, documents, notices, messages ------------------------------------------------------------
export async function saveDriveAction(id: string | null, input: DriveInput) {
  const { actor } = await getActor()
  const r = await run(() => saveDrive(actor, id, input)); if (r.ok) fresh(); return r
}
export async function driveLinkAction(id: string) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => driveRegistrationLink(tx, actor, id)))
  if (r.ok) { fresh(); revalidatePath('/events', 'layout') }
  return r
}
export async function saveProgrammeAction(id: string | null, input: ProgrammeInput) {
  const { actor } = await getActor()
  const r = await run(() => saveProgramme(actor, id, input)); if (r.ok) fresh(); return r
}
export async function deleteDocumentAction(id: string) {
  const { actor } = await getActor()
  const r = await run(() => deleteDocument(actor, id)); if (r.ok) fresh(); return r
}
export async function postNoticeAction(input: { collegeId?: string | null; title: string; body?: string | null; mail?: boolean }) {
  const { actor } = await getActor()
  const r = await run(() => postNotice(actor, input))
  if (r.ok) { fresh(); if (input.mail) await mailCollege(r.data!.collegeId, { title: r.data!.title, body: r.data!.body }) }
  return r
}
export async function deleteNoticeAction(id: string) {
  const { actor } = await getActor()
  const r = await run(() => deleteNotice(actor, id)); if (r.ok) fresh(); return r
}
export async function replyMessageAction(id: string, reply: string) {
  const { actor } = await getActor()
  const r = await run(() => replyMessage(actor, id, reply))
  if (r.ok) { fresh(); await mailCollege(r.data!.collegeId, r.data!.notice) }
  return r
}

// ---- College Leads ----------------------------------------------------------------------------------------------------------
export async function listCollegeLeadsAction(o: { college?: string; source?: string; quiz?: string; state?: string; q?: string; offset?: number; size?: number }) {
  const { actor } = await getActor()
  return run(() => withTenant(actor, (tx) => listCollegeLeads(tx, actor, { ...o, limit: o.size ?? 25 })))
}
const leadsFresh = () => { revalidatePath('/college-leads'); revalidatePath('/leads'); revalidatePath('/campus-connect', 'layout') }
export async function saveCollegeSiteAction(id: string | null, input: SiteInput) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => saveCollegeSite(tx, actor, id, input))); if (r.ok) leadsFresh(); return r
}
export async function addCollegeLeadAction(input: CollegeLeadInput) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => addCollegeLead(tx, actor, input))); if (r.ok) leadsFresh(); return r
}
export async function assignCollegeLeadAction(id: string, branchId: string) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => assignCollegeLead(tx, actor, { id, branchId }))); if (r.ok) leadsFresh(); return r
}
export async function editCollegeLeadAction(input: Parameters<typeof editCollegeLead>[2]) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => editCollegeLead(tx, actor, input))); if (r.ok) leadsFresh(); return r
}
export async function deleteCollegeLeadAction(id: string) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => deleteCollegeLead(tx, actor, id))); if (r.ok) leadsFresh(); return r
}
/** Those who signed up for an event before: they become college leads, and its next sign-ups too. */
export async function collegeLeadsFromEventAction(eventId: string) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => collegeLeadsFromEvent(tx, actor, eventId)))
  if (r.ok) { leadsFresh(); revalidatePath('/events', 'layout') }
  return r
}

// ---- the portal ----------------------------------------------------------------------------------------------------------
async function me() {
  const { session } = await getActor()
  if (session.role !== 'campus_contact') throw new Error('Forbidden')
  const c = await contactOf(session.userId)
  if (!c || c.status !== 'active') throw new Error('Your account is switched off. Please contact the institute.')
  return c
}
const portalFresh = () => { revalidatePath('/campus'); revalidatePath('/campus-connect', 'layout') }
export async function portalSaveBookingAction(id: string | null, input: BookingInput, asDraft: boolean) {
  const r = await run(async () => saveBooking(await me(), id, input, asDraft)); if (r.ok) portalFresh(); return r
}
export async function portalCancelBookingAction(id: string) {
  const r = await run(async () => cancelBooking(await me(), id)); if (r.ok) portalFresh(); return r
}
export async function portalRescheduleAction(id: string, input: { date: string; reason: string }) {
  const r = await run(async () => requestReschedule(await me(), id, input)); if (r.ok) portalFresh(); return r
}
export async function portalFeedbackAction(id: string, input: FeedbackInput) {
  const r = await run(async () => submitFeedback(await me(), id, input)); if (r.ok) portalFresh(); return r
}
export async function portalMessageAction(input: { kind: 'suggestion' | 'support'; subject: string; body: string }) {
  const r = await run(async () => sendMessage(await me(), input)); if (r.ok) portalFresh(); return r
}
export async function portalProfileAction(input: Parameters<typeof updateProfile>[1]) {
  const r = await run(async () => updateProfile(await me(), input)); if (r.ok) portalFresh(); return r
}
export async function portalCalendarAction(month: string) {
  return run(async () => collegeCalendar((await me()).collegeId, month))
}
export async function portalNoticesSeenAction() {
  const r = await run(async () => { await markNoticesSeen(await me()) }); if (r.ok) revalidatePath('/campus'); return r
}
