'use server'
// Campus Connect and College Leads (modules/campus, modules/college-leads): staff actions, the portal's own (checked against
// the signed-in contact and their college), and the open sign-up (no sign-in: limited per address, checks everything itself).
import { revalidatePath } from 'next/cache'
import { headers } from 'next/headers'
import { after } from 'next/server'
import { appOrigin } from '@/lib/app-url'
import { getActor } from '@/lib/auth/current'
import { assertCan, can } from '@/lib/auth/permissions'
import { clientIpFrom } from '@/lib/client-ip'
import { getConfig, saveConfig } from '@/lib/config/store'
import { withSystem, withTenant } from '@/lib/db/withTenant'
import { audit } from '@/lib/audit'
import { userMessage } from '@/lib/errors'
import { underLimit } from '@/lib/redis'
import {
  campusAlerts, campusSignup, cancelBooking, collegeCalendar, contactOf, createContact, decideBooking, decideCollegeChanges, decideContact, deleteCollege, deleteDocument, deleteNotice, driveRegistrationLink, markNoticesSeen, masterCalendar, postNotice, replyMessage, requestReschedule, resetContactPassword, runAsSeminar, saveBooking, saveCollege, saveDrive, saveProgramme, sendMessage, setBlockedDate, setCollegeBlocked, submitFeedback, updateProfile,
  type BookingInput, type CollegeInput, type ContactInput, type DriveInput, type FeedbackInput, type ProgrammeInput, type SignupExisting, type SignupInput,
} from '@/modules/campus/service'
import { mailAccountNow, mailApprovedNow, mailCollegeNow, mailStaffNow, type StaffTab } from '@/modules/campus/notify'
import { signupProblems, type SignupField } from '@/modules/campus/signup-rules'
import { addCollegeLead, assignCollegeLead, collegeLeadsFromEvent, deleteCollegeLead, editCollegeLead, listCollegeLeads, saveCollegeSite, type CollegeLeadInput, type SiteInput } from '@/modules/college-leads/service'

type Result<T = undefined> = { ok: true; data?: T } | { ok: false; error: string }
async function run<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try { return { ok: true, data: await fn() } } catch (e) {
    const zod = (e as { issues?: { message: string }[] }).issues
    return { ok: false, error: zod?.[0]?.message ?? userMessage(e, 'Something went wrong. Please try again.', 'action.error') }
  }
}
const fresh = () => { revalidatePath('/campus-connect', 'layout'); revalidatePath('/campus'); revalidatePath('/college-leads') }

/** After answering the person: every active contact of a college (none: of every college), and those at head office who can act. */
async function mailCollege(collegeId: string | null, notice: { title: string; body: string }) {
  const origin = await appOrigin()
  after(() => mailCollegeNow(collegeId, notice, origin))
}
async function mailStaff(line: { title: string; details: string }, tab: StaffTab) {
  const origin = await appOrigin()
  after(() => mailStaffNow(line.title, line.details, tab, origin))
}

/** Tells someone their account was turned down. */
async function mailAccount(c: { name: string; email: string }, _ready: false, reason?: string | null) {
  after(() => mailAccountNow(c, `We could not verify your Campus Connect account${reason ? `: ${reason}` : '.'}`))
}

/** The college icon in the panel's header: null for those without Campus Connect, who do not see it. */
export async function myCollegeAlertsAction() {
  try {
    const { actor } = await getActor()
    return can(actor, 'read', 'campus') ? await campusAlerts(actor) : null
  } catch {
    return null
  }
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
  const made = r.data!.created
  if (made) {
    after(() => mailAccountNow(made, 'We have received your Campus Connect request. Our team will check it, and we will e-mail you as soon as your login is ready. You cannot sign in until then.'))
    await mailStaff({ title: `New Campus Connect sign-up: ${made.name}`, details: `${made.role} at ${made.college}\nApprove or turn it down under Requests: their login stays off until then.` }, 'requests')
  }
  return { ok: true }
}

/** Someone signed up with an e-mail that already has a login, or a request waiting: tell that e-mail what stands. */
async function mailKnownSignup(k: SignupExisting) {
  const origin = await appOrigin()
  after(() => k.state === 'waiting'
    ? mailAccountNow(k, 'A Campus Connect sign-up was sent again with this e-mail. Your first request is still waiting to be verified, and we will e-mail you when your login is ready.')
    : mailAccountNow(k, 'A Campus Connect sign-up was sent with this e-mail, but it already has a login, so nothing was changed. Sign in with your password, or use Forgot Password. If this was not you, you need do nothing.', { label: 'Sign in', url: `${origin}/login` }))
}

// ---- staff: accounts, colleges -----------------------------------------------------------------------------------------
export async function createContactAction(input: ContactInput) {
  const { actor } = await getActor()
  const r = await run(() => createContact(actor, input))
  if (r.ok) {
    fresh()
    const origin = await appOrigin(), email = r.data!.email, name = String(input.name)
    // the password goes through staff; this also lets them choose their own straight away
    after(() => mailAccountNow({ name, email }, 'Your Campus Connect login is ready: sign in with this e-mail. Your techcadd contact will give you a first password, or you can choose your own now.', { label: 'Choose a password', url: `${origin}/login/forgot` }))
  }
  return r
}
export async function decideContactAction(id: string, action: 'approve' | 'reject' | 'block', reason?: string) {
  const { actor } = await getActor()
  const r = await run(() => decideContact(actor, id, action, reason))
  if (!r.ok) return r
  fresh()
  // waited for, not sent afterwards: whoever approved should see whether the e-mail really went
  const mail = r.data!.firstApproval ? await mailApprovedNow(r.data!, await appOrigin()) : null
  if (action === 'reject') await mailAccount(r.data!, false, reason)
  return { ok: true as const, data: { name: r.data!.name, email: r.data!.email, collegeId: r.data!.collegeId, mail } }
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
export async function deleteCollegeAction(id: string) {
  const { actor } = await getActor()
  const r = await run(() => deleteCollege(actor, id)); if (r.ok) fresh(); return r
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
/** A booking moved on from the portal: the college has it in writing, and head office knows there is something to answer. */
async function tellBothSides(x: { collegeId: string; notice: { title: string; body: string } | null; staff: { title: string; details: string } | null }) {
  if (x.notice) await mailCollege(x.collegeId, x.notice)
  if (x.staff) await mailStaff(x.staff, 'bookings')
}
const portalFresh = () => { revalidatePath('/campus'); revalidatePath('/campus-connect', 'layout') }
export async function portalSaveBookingAction(id: string | null, input: BookingInput, asDraft: boolean) {
  const r = await run(async () => saveBooking(await me(), id, input, asDraft))
  if (r.ok) { portalFresh(); await tellBothSides(r.data!) }
  return r
}
export async function portalCancelBookingAction(id: string) {
  const r = await run(async () => cancelBooking(await me(), id))
  if (r.ok) { portalFresh(); await tellBothSides(r.data!) }
  return r
}
export async function portalRescheduleAction(id: string, input: { date: string; reason: string }) {
  const r = await run(async () => requestReschedule(await me(), id, input))
  if (r.ok) { portalFresh(); await tellBothSides(r.data!) }
  return r
}
export async function portalFeedbackAction(id: string, input: FeedbackInput) {
  const r = await run(async () => submitFeedback(await me(), id, input))
  if (r.ok) { portalFresh(); await mailStaff(r.data!.staff, 'inbox') }
  return r
}
export async function portalMessageAction(input: { kind: 'suggestion' | 'support'; subject: string; body: string }) {
  const r = await run(async () => sendMessage(await me(), input))
  if (r.ok) { portalFresh(); await mailStaff(r.data!.staff, 'inbox') }
  return r
}
export async function portalProfileAction(input: Parameters<typeof updateProfile>[1]) {
  const r = await run(async () => updateProfile(await me(), input))
  if (r.ok) { portalFresh(); if (r.data!.waiting) await mailStaff({ title: `${input.college.name} asks to change its college profile`, details: 'Check the changes under Colleges: they apply once you accept them.' }, 'colleges') }
  return r
}
export async function portalCalendarAction(month: string) {
  return run(async () => collegeCalendar((await me()).collegeId, month))
}
export async function portalNoticesSeenAction() {
  const r = await run(async () => { await markNoticesSeen(await me()) }); if (r.ok) revalidatePath('/campus'); return r
}
