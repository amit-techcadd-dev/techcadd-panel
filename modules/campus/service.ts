// Campus Connect (migration 0118): the colleges' portal and head office's side of it.
//  - Accounts: an open link (/campus/signup) for a TPO, college staff or anyone else from a college: the login stays off
//    until someone with campus:staff verifies it. Staff can also make an account (the password is shown once).
//  - Bookings: request -> review -> approval -> confirmation -> completed -> feedback. An approved or confirmed booking holds
//    its slot: a closed date, a full day or the same person twice in a slot is refused.
//  - A confirmed booking can run as a seminar (modules/events): QR sign-up, quiz, certificates, and College Leads.
//  - The portal reads and writes on the server's own connection, always for the signed-in contact's own college.
//    Staff need their tick (checked here) and work across branches: colleges belong to the institute, not to a branch.
import { randomBytes } from 'crypto'
import { and, between, desc, eq, isNull, sql } from 'drizzle-orm'
import { z } from 'zod'
import { audit } from '@/lib/audit'
import { hashPassword } from '@/lib/auth/password'
import { assertCan, can } from '@/lib/auth/permissions'
import { getConfig } from '@/lib/config/store'
import {
  auditLogs, campusBlockedDates, campusBookings, campusContacts, campusDocuments, campusDrives, campusFeedback, campusMessages, campusNotices, campusProgrammes, collegeLeads, colleges, events, userRoles, users,
  type ActivityKind, type BookingStatus, type ContactType, type DocKind, type EventKind, type SlotTime,
} from '@/lib/db/schema'
import { withSystem, type Actor, type Tx } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'
import { ingestCollegeLead, findCollege } from '@/modules/college-leads/service'
import { createEvent } from '@/modules/events/service'
import { NAME, parseSignup, type SignupInput } from './signup-rules'
import { isValidPhone, normalizePhone } from '@/modules/people/phone'
import { siteHostOf } from '@/modules/web-leads/service'

const uuid = z.string().uuid()
const opt = (max: number) => z.preprocess((v) => (v == null ? null : String(v).trim() || null), z.string().max(max).nullable()).optional()
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick the date').refine((s) => !Number.isNaN(Date.parse(s)), 'Pick the date')
const optDay = z.preprocess((v) => v || null, day.nullable()).optional()
const count = z.preprocess((v) => (v === '' || v == null ? null : Number(v)), z.number().int().min(0).max(1_000_000).nullable()).optional()
const sys = <T>(on: Tx | undefined, fn: (t: Tx) => Promise<T>) => (on ? fn(on) : withSystem(fn))
const iso = (d: Date | string | null | undefined) => (d ? new Date(d).toISOString() : null)
const n = (v: unknown) => Number(v ?? 0)

export const ACTIVITIES: Record<ActivityKind, { label: string; about: string; event: EventKind }> = {
  technical_seminar: { label: 'Technical Seminar', about: 'AI, Machine Learning, Data Science, Cybersecurity, Robotics and more.', event: 'seminar' },
  workshop: { label: 'Workshop', about: 'Hands-on practical and technology-based workshops.', event: 'workshop' },
  industrial_visit: { label: 'Industrial Visit', about: 'Corporate exposure, factory visits and IT industry visits.', event: 'other' },
  college_event: { label: 'College Event', about: 'Technical fests, exhibitions, competitions and festivals.', event: 'competition' },
  guest_lecture: { label: 'Guest Lecture', about: 'Industry experts, technical professionals and corporate speakers.', event: 'seminar' },
  placement_drive: { label: 'Placement Drive', about: 'Campus recruitment, pooled drives and walk-in interviews.', event: 'other' },
  career_guidance: { label: 'Career Guidance Session', about: 'Career counselling, skill gap analysis and future opportunities.', event: 'seminar' },
  tech_demo: { label: 'Technology Demonstration', about: 'AI-powered robots, new technologies, live demos and innovations.', event: 'seminar' },
}
const EVENT_LABEL: Record<EventKind, string> = { seminar: 'Seminar', workshop: 'Workshop', webinar: 'Webinar', bootcamp: 'Bootcamp', competition: 'Competition', other: 'Event' }
export const CONTACT_TYPES: Record<ContactType, string> = { tpo: 'TPO (Training & Placement Officer)', staff: 'College staff / faculty', hod: 'Head of Department', principal: 'Principal / Director', coordinator: 'Placement coordinator', other: 'Other' }
export const BOOKING_STATUS: Record<BookingStatus, string> = { draft: 'Draft', submitted: 'Submitted', under_review: 'Under review', approved: 'Approved', confirmed: 'Confirmed', reschedule_requested: 'Rescheduling requested', completed: 'Completed', cancelled: 'Cancelled', rejected: 'Rejected' }
export const SLOT_LABEL: Record<SlotTime, string> = { morning: 'Morning', afternoon: 'Afternoon', full_day: 'Full day' }
export const DOC_KINDS: Record<DocKind, string> = { certificate: 'Certificate', photo: 'Event photographs', report: 'Event report', attendance: 'Attendance sheet', placement: 'Placement report', feedback: 'Feedback summary', brochure: 'Programme brochure', other: 'Other' }
const HOLDS_SLOT: BookingStatus[] = ['approved', 'confirmed', 'reschedule_requested']
const newPassword = () => `${randomBytes(6).toString('base64url')}${randomBytes(2).readUInt16BE(0) % 90 + 10}!`
const overlaps = (a: SlotTime, b: SlotTime) => a === b || a === 'full_day' || b === 'full_day'

/** How many activities can run on one day (Campus Connect → Calendar). */
export const dailyCapacity = async () => Math.max(1, Number((await getConfig('campus')).config.dailyCapacity) || 1)

/** The contact behind a login, active or not. */
export async function contactOf(userId: string, on?: Tx) {
  const [c] = await sys(on, (tx) => tx.select().from(campusContacts).where(eq(campusContacts.userId, userId)))
  return c ?? null
}
export type Contact = NonNullable<Awaited<ReturnType<typeof contactOf>>>
const contactLabel = (c: { type: ContactType; otherType: string | null }) => (c.type === 'other' && c.otherType ? c.otherType : CONTACT_TYPES[c.type])

const showDay = (d: string) => new Date(`${d}T00:00:00+05:30`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })
const whatOf = (b: { activity: ActivityKind; topic: string | null }) => `${ACTIVITIES[b.activity].label}${b.topic ? `: ${b.topic}` : ''}`
const seminarStart = (date: string, time: SlotTime) => new Date(`${date}T${time === 'afternoon' ? '14:00' : '10:00'}:00+05:30`)
/** A booking that will not happen: its seminar stops taking sign-ups, so students are not left joining something cancelled. */
const closeSeminar = async (tx: Tx, eventId: string | null) => { if (eventId) await tx.update(events).set({ closesAt: new Date() }).where(eq(events.id, eventId)) }

// ---- the open sign-up link ------------------------------------------------------------------------------------------
export type { SignupInput }
/** Who to tell, by e-mail only, that this e-mail already has a login or a request waiting. */
export type SignupExisting = { name: string; email: string; state: 'waiting' | 'has_login' }

/**
 * Someone signs up on the open link: their login is made switched off, and head office verifies it. An e-mail that already
 * has a login gets the same answer on screen and changes nothing, so the page cannot be used to find out who has an account;
 * `existing` lets the caller tell the owner of that e-mail by mail instead, so a real person is not left wondering.
 */
export async function campusSignup(raw: SignupInput, on?: Tx): Promise<{ ok: true; existing?: SignupExisting; created?: { name: string; email: string; college: string; role: string } }> {
  const v = parseSignup(raw)
  const passwordHash = await hashPassword(v.password) // before the look-up: both answers take the same time
  return sys(on, async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`campus-signup:${v.email}`}))`)
    const [taken] = await tx.select({ id: users.id, name: users.name, isActive: users.isActive, deletedAt: users.deletedAt }).from(users).where(sql`lower(${users.email}) = ${v.email}`)
    if (taken) {
      const [k] = await tx.select({ status: campusContacts.status }).from(campusContacts).where(eq(campusContacts.userId, taken.id))
      if (taken.deletedAt) return { ok: true as const }
      if (k?.status === 'pending') return { ok: true as const, existing: { name: taken.name, email: v.email, state: 'waiting' as const } }
      return taken.isActive ? { ok: true as const, existing: { name: taken.name, email: v.email, state: 'has_login' as const } } : { ok: true as const }
    }
    const host = siteHostOf(v.website)
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`campus-college:${v.collegeName.toLowerCase()}`}))`)
    let college = await findCollege(tx, { site: host, name: v.collegeName })
    if (!college) {
      ;[college] = await tx.insert(colleges).values({ name: v.collegeName, website: host ? `https://${host}` : null, siteHost: host, city: v.city ?? null, state: v.state ?? null, university: v.university ?? null, status: 'pending' }).returning()
    }
    const phone = normalizePhone(v.phone)
    const [u] = await tx.insert(users).values({ name: v.name, email: v.email, phone, branchId: null, passwordHash, isActive: false, mustChangePassword: false }).returning({ id: users.id })
    await tx.insert(userRoles).values({ userId: u.id, role: 'campus_contact' })
    const [c] = await tx.insert(campusContacts).values({ collegeId: college.id, userId: u.id, type: v.type, otherType: v.type === 'other' ? v.otherType ?? null : null, name: v.name, designation: v.designation ?? null, department: v.department ?? null, phone, email: v.email, status: 'pending', selfSignup: true }).returning({ id: campusContacts.id })
    // they are also a college lead, as anyone who leaves their number on a form
    await ingestCollegeLead(tx, { source: 'signup', name: v.name, phone, email: v.email, department: v.department, location: v.city ?? college.city, college, message: `Signed up on Campus Connect as ${v.type === 'other' ? v.otherType : CONTACT_TYPES[v.type]}${v.designation ? ` (${v.designation})` : ''}` }, { quiet: true })
    await tx.insert(auditLogs).values({ userId: null, action: 'signup', entity: 'campus_contact', entityId: c.id, after: { college: college.name, type: v.type } as never })
    return { ok: true as const, created: { name: v.name, email: v.email, college: college.name, role: v.type === 'other' ? v.otherType ?? 'Other' : CONTACT_TYPES[v.type] } }
  })
}

// ---- accounts (staff) -----------------------------------------------------------------------------------------------
const contactInput = z.object({
  collegeId: uuid,
  type: z.enum(Object.keys(CONTACT_TYPES) as [ContactType, ...ContactType[]]), otherType: opt(80),
  name: z.string().trim().min(2, 'Write the name').max(100), designation: opt(100), department: opt(100),
  phone: z.string().trim().refine(isValidPhone, 'Enter a 10-digit mobile number'),
  email: z.string().trim().toLowerCase().email('Enter a valid e-mail (it is their login)').max(160),
})
export type ContactInput = z.input<typeof contactInput>

/** Head office makes the login for a college's TPO or staff. Returns the password, shown once. */
export async function createContact(actor: Actor, raw: ContactInput, on?: Tx) {
  assertCan(actor, 'staff', 'campus')
  const v = contactInput.parse(raw)
  return sys(on, async (tx) => {
    const [taken] = await tx.select({ id: users.id }).from(users).where(sql`lower(${users.email}) = ${v.email}`)
    if (taken) throw new Error('This e-mail already has a login: use another one')
    const [college] = await tx.select().from(colleges).where(eq(colleges.id, v.collegeId))
    if (!college) throw new Error('College not found')
    const password = newPassword(), phone = normalizePhone(v.phone)
    const [u] = await tx.insert(users).values({ name: v.name, email: v.email, phone, branchId: null, passwordHash: await hashPassword(password), mustChangePassword: true }).returning({ id: users.id })
    await tx.insert(userRoles).values({ userId: u.id, role: 'campus_contact' })
    const [c] = await tx.insert(campusContacts).values({ collegeId: college.id, userId: u.id, type: v.type, otherType: v.type === 'other' ? v.otherType ?? null : null, name: v.name, designation: v.designation ?? null, department: v.department ?? null, phone, email: v.email, status: 'active', verifiedBy: actor.userId, verifiedAt: new Date() }).returning({ id: campusContacts.id })
    if (college.status === 'pending') await tx.update(colleges).set({ status: 'verified', updatedAt: new Date() }).where(eq(colleges.id, college.id))
    await audit(tx, actor, { action: 'create', entity: 'campus_contact', entityId: c.id, after: { college: college.name, email: v.email, type: v.type } })
    return { id: c.id, email: v.email, password }
  })
}

/** Verify (login on), turn down, block or unblock someone. Returns who to tell. */
export async function decideContact(actor: Actor, rawId: string, action: 'approve' | 'reject' | 'block', reason?: string | null, on?: Tx) {
  assertCan(actor, 'staff', 'campus')
  const why = z.preprocess((v) => (v == null ? null : String(v).trim() || null), z.string().max(300).nullable()).parse(reason)
  if (action === 'reject' && !why) throw new Error('Write why, so they can be told')
  return sys(on, async (tx) => {
    const [c] = await tx.select().from(campusContacts).where(eq(campusContacts.id, uuid.parse(rawId))).for('update')
    if (!c) throw new Error('Account not found')
    const on_ = action === 'approve'
    await tx.update(campusContacts).set({ status: on_ ? 'active' : action === 'reject' ? 'rejected' : 'blocked', statusReason: on_ ? null : why, verifiedBy: actor.userId, verifiedAt: new Date() }).where(eq(campusContacts.id, c.id))
    await tx.update(users).set({ isActive: on_ }).where(eq(users.id, c.userId))
    if (on_) await tx.update(colleges).set({ status: 'verified', updatedAt: new Date() }).where(and(eq(colleges.id, c.collegeId), eq(colleges.status, 'pending')))
    await audit(tx, actor, { action, entity: 'campus_contact', entityId: c.id, before: { status: c.status }, after: { reason: why } })
    const [info] = (await tx.execute<{ college: string; manager: string | null; manager_phone: string | null; manager_email: string | null }>(sql`
      select k.name as college, u.name as manager, u.phone as manager_phone, u.email as manager_email from colleges k left join users u on u.id = k.manager_id where k.id = ${c.collegeId}::uuid`)).rows
    // told whenever a login comes on (not only the first time): someone turned down earlier and then approved needs it just as much
    return { name: c.name, email: c.email, collegeId: c.collegeId, college: info.college, manager: info.manager ? { name: info.manager, phone: info.manager_phone, email: info.manager_email } : null, firstApproval: on_ && c.status !== 'active' }
  })
}

export async function resetContactPassword(actor: Actor, rawId: string, on?: Tx) {
  assertCan(actor, 'staff', 'campus')
  return sys(on, async (tx) => {
    const [c] = await tx.select().from(campusContacts).where(eq(campusContacts.id, uuid.parse(rawId)))
    if (!c) throw new Error('Account not found')
    const password = newPassword()
    await tx.update(users).set({ passwordHash: await hashPassword(password), mustChangePassword: true, passwordChangedAt: new Date() }).where(eq(users.id, c.userId))
    await audit(tx, actor, { action: 'reset_password', entity: 'campus_contact', entityId: c.id })
    return { email: c.email, password }
  })
}

export type ContactRow = { id: string; collegeId: string; college: string; site: string | null; type: ContactType; typeLabel: string; name: string; designation: string | null; department: string | null; phone: string; email: string; status: string; statusReason: string | null; selfSignup: boolean; createdAt: string; lastLoginAt: string | null }
export async function listContacts(actor: Actor, on?: Tx, college?: string): Promise<ContactRow[]> {
  assertCan(actor, 'read', 'campus')
  return sys(on, async (tx) => (await tx.execute<Record<string, never>>(sql`
    select k.*, c.name as college, c.site_host, u.last_login_at from campus_contacts k join colleges c on c.id = k.college_id join users u on u.id = k.user_id
    where (${college ?? null}::uuid is null or k.college_id = ${college ?? null}::uuid)
    order by (k.status = 'pending') desc, k.created_at desc limit 2000`)).rows.map((r) => ({
    id: r.id, collegeId: r.college_id, college: r.college, site: r.site_host, type: r.type, typeLabel: contactLabel({ type: r.type, otherType: r.other_type }), name: r.name, designation: r.designation, department: r.department, phone: r.phone, email: r.email, status: r.status, statusReason: r.status_reason, selfSignup: r.self_signup, createdAt: iso(r.created_at)!, lastLoginAt: iso(r.last_login_at),
  })))
}

// ---- colleges ---------------------------------------------------------------------------------------------------------
const collegeInput = z.object({
  name: z.string().trim().min(3, 'Write the college’s name').max(200),
  website: z.preprocess((v) => (v == null ? '' : String(v).trim()), z.string().max(300)).refine((v) => !v || !!siteHostOf(v), 'Enter the website, like abccollege.edu.in'),
  address: opt(300), city: opt(100), state: opt(100), pincode: opt(12), university: opt(200), accreditation: opt(200), departments: opt(1000), coursesOffered: opt(1000), studentStrength: count, placementCoordinator: opt(300), otherContacts: opt(1000),
})
export type CollegeInput = z.input<typeof collegeInput>
const collegeValues = (v: z.output<typeof collegeInput>) => {
  const host = siteHostOf(v.website)
  return { name: v.name, website: host ? `https://${host}` : null, siteHost: host, address: v.address ?? null, city: v.city ?? null, state: v.state ?? null, pincode: v.pincode ?? null, university: v.university ?? null, accreditation: v.accreditation ?? null, departments: v.departments ?? null, coursesOffered: v.coursesOffered ?? null, studentStrength: v.studentStrength ?? null, placementCoordinator: v.placementCoordinator ?? null, otherContacts: v.otherContacts ?? null }
}
async function collegeClash(tx: Tx, id: string | null, name: string, host: string | null) {
  const [same] = await tx.select({ id: colleges.id, name: colleges.name }).from(colleges).where(sql`(lower(${colleges.name}) = lower(${name}) or (${host}::text is not null and ${colleges.siteHost} = ${host})) and (${id}::uuid is null or ${colleges.id} <> ${id}::uuid)`).limit(1)
  if (same) throw new Error(`${same.name} is already on the list with this name or website`)
}

export async function saveCollege(actor: Actor, id: string | null, raw: CollegeInput & { branchId?: string | null; managerId?: string | null }, on?: Tx) {
  assertCan(actor, 'update', 'campus')
  const v = collegeInput.parse(raw)
  const branchId = z.preprocess((x) => x || null, uuid.nullable()).parse(raw.branchId)
  const managerId = z.preprocess((x) => x || null, uuid.nullable()).parse(raw.managerId)
  return sys(on, async (tx) => {
    const values = collegeValues(v)
    await collegeClash(tx, id, values.name, values.siteHost)
    if (id) {
      const r = await tx.update(colleges).set({ ...values, branchId, managerId, updatedAt: new Date() }).where(eq(colleges.id, uuid.parse(id))).returning({ id: colleges.id })
      if (!r.length) throw new Error('College not found')
      await audit(tx, actor, { action: 'update', entity: 'college', entityId: id, after: { name: values.name, branchId, managerId } })
      await tx.execute(sql`update college_leads set college_name = ${values.name}, site_host = ${values.siteHost}, source_url = ${values.website} where college_id = ${id}`)
      return id
    }
    const [row] = await tx.insert(colleges).values({ ...values, branchId, managerId, status: 'verified', createdBy: actor.userId }).returning({ id: colleges.id })
    await audit(tx, actor, { action: 'create', entity: 'college', entityId: row.id, after: { name: values.name } })
    return row.id
  })
}

/** What the college's own people changed on their profile: applied, or set aside. */
export async function decideCollegeChanges(actor: Actor, rawId: string, apply: boolean, on?: Tx) {
  assertCan(actor, 'update', 'campus')
  return sys(on, async (tx) => {
    const [c] = await tx.select().from(colleges).where(eq(colleges.id, uuid.parse(rawId))).for('update')
    if (!c?.pendingChanges) throw new Error('Nothing is waiting for this college')
    if (apply) {
      const v = collegeInput.parse(c.pendingChanges)
      const values = collegeValues(v)
      await collegeClash(tx, c.id, values.name, values.siteHost)
      await tx.update(colleges).set({ ...values, pendingChanges: null, updatedAt: new Date() }).where(eq(colleges.id, c.id))
      await tx.execute(sql`update college_leads set college_name = ${values.name}, site_host = ${values.siteHost}, source_url = ${values.website} where college_id = ${c.id}`)
    } else await tx.update(colleges).set({ pendingChanges: null, updatedAt: new Date() }).where(eq(colleges.id, c.id))
    await audit(tx, actor, { action: apply ? 'approve' : 'reject', entity: 'college', entityId: c.id })
    await tx.insert(campusNotices).values({ collegeId: c.id, title: apply ? 'Your college profile changes were approved' : 'Your college profile changes were not applied', createdBy: actor.userId })
    return { collegeId: c.id }
  })
}

export async function setCollegeBlocked(actor: Actor, rawId: string, blocked: boolean, on?: Tx) {
  assertCan(actor, 'update', 'campus')
  await sys(on, async (tx) => {
    const r = await tx.update(colleges).set({ status: blocked ? 'blocked' : 'verified', updatedAt: new Date() }).where(eq(colleges.id, uuid.parse(rawId))).returning({ id: colleges.id })
    if (!r.length) throw new Error('College not found')
    await audit(tx, actor, { action: blocked ? 'block' : 'unblock', entity: 'college', entityId: rawId })
  })
}

/** The Campus Partnership Score: activities, students reached, placement work, ratings and how steady the work is. */
export const partnerTier = (score: number) => (score >= 100 ? 'Strategic Campus Partner' : score >= 50 ? 'Platinum Campus Partner' : score >= 20 ? 'Active Campus Partner' : 'New Campus Partner')
export type CollegeRow = typeof colleges.$inferSelect & { branch: string | null; manager: string | null; contacts: number; bookings: number; completed: number; upcoming: number; students: number; drives: number; rating: number | null; leads: number; waiting: number; score: number; tier: string }
const COLLEGE_SQL = (where: ReturnType<typeof sql>) => sql`
  with f as (
    select c.id,
      (select count(*)::int from campus_contacts k where k.college_id = c.id and k.status = 'active') as contacts,
      (select count(*)::int from campus_bookings b where b.college_id = c.id and b.status <> 'draft') as bookings,
      (select count(*)::int from campus_bookings b where b.college_id = c.id and b.status = 'completed') as completed,
      (select count(*)::int from campus_bookings b where b.college_id = c.id and b.status in ('approved', 'confirmed', 'reschedule_requested')) as upcoming,
      (select coalesce(sum(b.students_attended), 0)::int from campus_bookings b where b.college_id = c.id and b.status = 'completed') as students,
      (select count(*)::int from campus_bookings b where b.college_id = c.id and b.status = 'completed' and b.activity = 'placement_drive') as drives,
      (select round(avg(x.overall), 1) from campus_feedback x where x.college_id = c.id) as rating,
      (select count(distinct to_char(coalesce(b.confirmed_date, b.preferred_date), 'YYYY-MM'))::int from campus_bookings b where b.college_id = c.id and b.status = 'completed') as months,
      (select count(*)::int from college_leads l where l.college_id = c.id) as leads,
      (select count(*)::int from campus_bookings b where b.college_id = c.id and b.status in ('submitted', 'under_review', 'reschedule_requested')) as waiting
    from colleges c)
  select c.*, br.name as branch, u.name as manager, f.contacts, f.bookings, f.completed, f.upcoming, f.students, f.drives, f.rating, f.leads, f.waiting,
    (f.completed * 10 + least(f.students / 20, 30) + f.drives * 10 + round(coalesce(f.rating, 0) * 4) + f.months * 3)::int as score
  from colleges c join f on f.id = c.id left join branches br on br.id = c.branch_id left join users u on u.id = c.manager_id
  where ${where}`
const toCollege = (r: Record<string, never>): CollegeRow => ({
  id: r.id, name: r.name, website: r.website, siteHost: r.site_host, address: r.address, city: r.city, state: r.state, pincode: r.pincode, university: r.university, accreditation: r.accreditation, departments: r.departments, coursesOffered: r.courses_offered, studentStrength: r.student_strength, placementCoordinator: r.placement_coordinator, otherContacts: r.other_contacts, branchId: r.branch_id, managerId: r.manager_id, status: r.status, pendingChanges: r.pending_changes, createdBy: r.created_by, createdAt: r.created_at, updatedAt: r.updated_at,
  branch: r.branch, manager: r.manager, contacts: r.contacts, bookings: r.bookings, completed: r.completed, upcoming: r.upcoming, students: r.students, drives: r.drives, rating: r.rating == null ? null : Number(r.rating), leads: r.leads, waiting: r.waiting, score: r.score, tier: partnerTier(r.score),
})
export async function listColleges(actor: Actor, on?: Tx): Promise<CollegeRow[]> {
  assertCan(actor, 'read', 'campus')
  return sys(on, async (tx) => (await tx.execute<Record<string, never>>(sql`${COLLEGE_SQL(sql`true`)} order by (c.pending_changes is not null) desc, lower(c.name) limit 3000`)).rows.map(toCollege))
}

/**
 * Deletes a college that never really started: a test, a mistake, spam. Anything with history is refused, with what to do
 * about it. Logins that were never on go too (their e-mail is freed, so the person can sign up again); leads already in a
 * branch and leads from a seminar stay, under the college's name.
 */
export async function deleteCollege(actor: Actor, rawId: string, on?: Tx) {
  assertCan(actor, 'delete', 'campus')
  const id = uuid.parse(rawId)
  return sys(on, async (tx) => {
    const [c] = await tx.select().from(colleges).where(eq(colleges.id, id)).for('update')
    if (!c) throw new Error('College not found')
    const [x] = (await tx.execute<Record<string, string>>(sql`select
      (select count(*) from campus_contacts where college_id = ${id}::uuid and status = 'active') as active,
      (select count(*) from campus_bookings where college_id = ${id}::uuid and status in ('submitted', 'under_review', 'approved', 'confirmed', 'reschedule_requested')) as live,
      (select count(*) from campus_bookings where college_id = ${id}::uuid and status = 'completed') as done,
      (select count(*) from campus_feedback where college_id = ${id}::uuid) as feedback,
      (select count(*) from campus_drives where college_id = ${id}::uuid) as drives`)).rows
    const why = [
      n(x.done) || n(x.feedback) ? 'it has completed activities, and that history must stay: block it instead' : null,
      n(x.active) ? `it has ${n(x.active)} active login${n(x.active) === 1 ? '' : 's'}: block ${n(x.active) === 1 ? 'it' : 'them'} first under Accounts` : null,
      n(x.live) ? `it has ${n(x.live)} live booking${n(x.live) === 1 ? '' : 's'}: cancel or reject ${n(x.live) === 1 ? 'it' : 'them'} first` : null,
      n(x.drives) ? `it has ${n(x.drives)} placement drive${n(x.drives) === 1 ? '' : 's'}: it cannot be deleted while they are there` : null,
    ].filter(Boolean)
    if (why.length) throw new Error(`${c.name} cannot be deleted: ${why.join('; ')}.`)
    const people = await tx.select({ id: campusContacts.id, userId: campusContacts.userId }).from(campusContacts).where(eq(campusContacts.collegeId, id))
    await tx.delete(campusDocuments).where(eq(campusDocuments.collegeId, id))
    await tx.delete(campusNotices).where(eq(campusNotices.collegeId, id))
    await tx.delete(campusMessages).where(eq(campusMessages.collegeId, id))
    await tx.delete(campusBookings).where(eq(campusBookings.collegeId, id))
    await tx.delete(campusContacts).where(eq(campusContacts.collegeId, id))
    for (const p of people) await tx.update(users).set({ isActive: false, deletedAt: new Date(), deletedBy: actor.userId, email: `deleted-${p.userId}@deleted.invalid` }).where(eq(users.id, p.userId))
    await tx.update(events).set({ collegeId: null }).where(eq(events.collegeId, id))
    const gone = await tx.delete(collegeLeads).where(and(eq(collegeLeads.collegeId, id), eq(collegeLeads.source, 'signup'), isNull(collegeLeads.enquiryId))).returning({ id: collegeLeads.id })
    const kept = await tx.update(collegeLeads).set({ collegeId: null, collegeName: c.name }).where(eq(collegeLeads.collegeId, id)).returning({ id: collegeLeads.id })
    await tx.delete(colleges).where(eq(colleges.id, id))
    await audit(tx, actor, { action: 'delete', entity: 'college', entityId: id, before: { name: c.name, site: c.siteHost, logins: people.length, leadsDeleted: gone.length, leadsKept: kept.length } })
    return { name: c.name, leadsKept: kept.length }
  })
}

// ---- bookings ---------------------------------------------------------------------------------------------------------
const bookingInput = z.object({
  activity: z.enum(Object.keys(ACTIVITIES) as [ActivityKind, ...ActivityKind[]], { message: 'Choose the activity' }),
  programmeId: z.preprocess((v) => v || null, uuid.nullable()).optional(),
  topic: opt(200), preferredDate: day, alternateDate: optDay,
  preferredTime: z.enum(['morning', 'afternoon', 'full_day']),
  department: opt(150), targetStudents: opt(150), expectedStrength: count, semester: opt(60), venue: opt(200), requirements: opt(2000),
}).refine((b) => !b.alternateDate || b.alternateDate !== b.preferredDate, { message: 'The alternate date must be a different day', path: ['alternateDate'] })
export type BookingInput = z.input<typeof bookingInput>

const noLock = (s: Tx, key: string) => s.execute(sql`select pg_advisory_xact_lock(hashtext(${key}))`)

/** Why this slot cannot be held, or null. Call inside a transaction holding the day's lock. */
async function slotProblem(tx: Tx, d: string, time: SlotTime, exclude: string | null, assignedTo: string | null) {
  const [closed] = await tx.select({ reason: campusBlockedDates.reason }).from(campusBlockedDates).where(eq(campusBlockedDates.day, d))
  if (closed) return `${d} is closed (${closed.reason})`
  const held = (await tx.execute<{ id: string; time: SlotTime; assigned_to: string | null }>(sql`
    select id, coalesce(confirmed_time, preferred_time) as time, assigned_to from campus_bookings
    where confirmed_date = ${d}::date and status in ('approved', 'confirmed', 'reschedule_requested') and (${exclude}::uuid is null or id <> ${exclude}::uuid)`)).rows
  if (held.length >= (await dailyCapacity())) return `${d} is fully booked: choose another date`
  if (assignedTo && held.some((h) => h.assigned_to === assignedTo && overlaps(h.time, time))) return 'That person is already on another activity in this slot'
  return null
}

const nextBookingNo = async (tx: Tx) => (await tx.execute<{ n: string }>(sql`select 'CC-' || to_char(now() at time zone 'Asia/Kolkata', 'YY') || '-' || lpad(nextval('campus_booking_seq')::text, 6, '0') as n`)).rows[0].n

async function checkRequested(tx: Tx, v: z.output<typeof bookingInput>) {
  if (v.preferredDate < todayIST()) throw new Error('The preferred date has passed: choose a coming date')
  if (v.alternateDate && v.alternateDate < todayIST()) throw new Error('The alternate date has passed')
  const problem = await slotProblem(tx, v.preferredDate, v.preferredTime, null, null)
  if (problem) throw new Error(problem)
}

/** A contact's request (or a draft). Only for their own college; the slot is held only once approved. */
export async function saveBooking(contact: Contact, id: string | null, raw: BookingInput, asDraft: boolean, on?: Tx) {
  const v = bookingInput.parse(raw)
  return sys(on, async (tx) => {
    const [college] = await tx.select({ status: colleges.status, name: colleges.name }).from(colleges).where(eq(colleges.id, contact.collegeId))
    if (college?.status === 'blocked') throw new Error('Your college’s bookings are on hold: please contact the institute')
    if (v.programmeId) {
      const [p] = await tx.select({ id: campusProgrammes.id }).from(campusProgrammes).where(and(eq(campusProgrammes.id, v.programmeId), eq(campusProgrammes.isActive, true)))
      if (!p) throw new Error('That programme is not offered any more')
    }
    if (!asDraft) await checkRequested(tx, v)
    const values = { activity: v.activity, programmeId: v.programmeId ?? null, topic: v.topic ?? null, preferredDate: v.preferredDate, alternateDate: v.alternateDate ?? null, preferredTime: v.preferredTime, department: v.department ?? null, targetStudents: v.targetStudents ?? null, expectedStrength: v.expectedStrength ?? null, semester: v.semester ?? null, venue: v.venue ?? null, requirements: v.requirements ?? null, status: (asDraft ? 'draft' : 'submitted') as BookingStatus, updatedAt: new Date() }
    let bookingId = id, bookingNo: string
    if (id) {
      const [cur] = await tx.select().from(campusBookings).where(and(eq(campusBookings.id, uuid.parse(id)), eq(campusBookings.collegeId, contact.collegeId))).for('update')
      if (!cur) throw new Error('Booking not found')
      if (cur.status !== 'draft') throw new Error('Only a draft can be changed: this one is already sent')
      await tx.update(campusBookings).set(values).where(eq(campusBookings.id, cur.id))
      bookingNo = cur.bookingNo
    } else {
      bookingNo = await nextBookingNo(tx)
      const [row] = await tx.insert(campusBookings).values({ ...values, bookingNo, collegeId: contact.collegeId, contactId: contact.id }).returning({ id: campusBookings.id })
      bookingId = row.id
    }
    await tx.insert(auditLogs).values({ userId: contact.userId, action: asDraft ? 'draft' : 'submit', entity: 'campus_booking', entityId: bookingId, after: { bookingNo, activity: v.activity, date: v.preferredDate } as never })
    if (asDraft) return { id: bookingId!, bookingNo, status: values.status, collegeId: contact.collegeId, notice: null, staff: null }
    const when = `${showDay(v.preferredDate)} (${SLOT_LABEL[v.preferredTime]})`
    const notice = { title: `We received booking ${bookingNo}`, body: `${whatOf({ activity: v.activity, topic: v.topic ?? null })}\nRequested date: ${when}\nWe will review it and tell you as soon as it is approved.` }
    await tx.insert(campusNotices).values({ collegeId: contact.collegeId, ...notice, createdBy: contact.userId })
    return { id: bookingId!, bookingNo, status: values.status, collegeId: contact.collegeId, notice, staff: { title: `New booking request from ${college?.name}`, details: `${bookingNo}: ${whatOf({ activity: v.activity, topic: v.topic ?? null })}\nRequested date: ${when}\nBy: ${contact.name}` } }
  })
}

/** A contact cancels their college's booking (before it is done). */
export async function cancelBooking(contact: Contact, rawId: string, on?: Tx) {
  return sys(on, async (tx) => {
    const [b] = await tx.select().from(campusBookings).where(and(eq(campusBookings.id, uuid.parse(rawId)), eq(campusBookings.collegeId, contact.collegeId))).for('update')
    if (!b) throw new Error('Booking not found')
    if (['completed', 'cancelled', 'rejected'].includes(b.status)) throw new Error('This booking is already closed')
    await tx.update(campusBookings).set({ status: 'cancelled', updatedAt: new Date() }).where(eq(campusBookings.id, b.id))
    await closeSeminar(tx, b.eventId)
    await tx.insert(auditLogs).values({ userId: contact.userId, action: 'cancel', entity: 'campus_booking', entityId: b.id, before: { status: b.status } as never })
    if (b.status === 'draft') return { bookingNo: b.bookingNo, collegeId: contact.collegeId, notice: null, staff: null }
    const notice = { title: `Booking ${b.bookingNo} was cancelled by your college`, body: `${whatOf(b)}\nCancelled by ${contact.name}.` }
    await tx.insert(campusNotices).values({ collegeId: contact.collegeId, ...notice, createdBy: contact.userId })
    return { bookingNo: b.bookingNo, collegeId: contact.collegeId, notice, staff: { title: `A college cancelled booking ${b.bookingNo}`, details: `${whatOf(b)}\nCancelled by ${contact.name}.${b.confirmedDate ? `\nIt was held for ${showDay(b.confirmedDate)}: that slot is free again.` : ''}${b.eventId ? '\nIts seminar has stopped taking sign-ups.' : ''}` } }
  })
}

/** A contact asks for another date; the booking keeps its slot until head office answers. */
export async function requestReschedule(contact: Contact, rawId: string, raw: { date: string; reason: string }, on?: Tx) {
  const date = day.parse(raw.date)
  const reason = z.string().trim().min(3, 'Write why').max(500).parse(raw.reason)
  if (date < todayIST()) throw new Error('Choose a coming date')
  return sys(on, async (tx) => {
    const [b] = await tx.select().from(campusBookings).where(and(eq(campusBookings.id, uuid.parse(rawId)), eq(campusBookings.collegeId, contact.collegeId))).for('update')
    if (!b) throw new Error('Booking not found')
    if (!['approved', 'confirmed'].includes(b.status)) throw new Error('Only an approved or confirmed booking can be moved')
    await tx.update(campusBookings).set({ status: 'reschedule_requested', rescheduleDate: date, rescheduleReason: reason, updatedAt: new Date() }).where(eq(campusBookings.id, b.id))
    await tx.insert(auditLogs).values({ userId: contact.userId, action: 'reschedule', entity: 'campus_booking', entityId: b.id, after: { date, reason } as never })
    const notice = { title: `We received your request to move booking ${b.bookingNo}`, body: `${whatOf(b)}\nAsked for: ${showDay(date)}\nYour current date stays booked until we answer.` }
    await tx.insert(campusNotices).values({ collegeId: contact.collegeId, ...notice, createdBy: contact.userId })
    return { collegeId: contact.collegeId, notice, staff: { title: `A college asks to move booking ${b.bookingNo}`, details: `${whatOf(b)}\nAsked for: ${showDay(date)}\nWhy: ${reason}\nBy: ${contact.name}` } }
  })
}

export type BookingAction = 'review' | 'approve' | 'confirm' | 'reject' | 'reschedule' | 'reopen' | 'assign' | 'complete' | 'cancel'
const decision = z.object({
  action: z.enum(['review', 'approve', 'confirm', 'reject', 'reschedule', 'reopen', 'assign', 'complete', 'cancel']),
  date: optDay, time: z.preprocess((v) => v || null, z.enum(['morning', 'afternoon', 'full_day']).nullable()).optional(),
  branchId: z.preprocess((v) => v || null, uuid.nullable()).optional(), assignedTo: z.preprocess((v) => v || null, uuid.nullable()).optional(),
  note: opt(1000), attended: count,
})
const FROM: Record<BookingAction, BookingStatus[]> = {
  review: ['submitted'], approve: ['submitted', 'under_review'], confirm: ['approved', 'submitted', 'under_review'], reject: ['submitted', 'under_review', 'approved', 'reschedule_requested'],
  reschedule: ['reschedule_requested', 'approved', 'confirmed'], reopen: ['reschedule_requested'], assign: ['submitted', 'under_review', 'approved', 'confirmed', 'reschedule_requested'], complete: ['confirmed', 'approved'], cancel: ['submitted', 'under_review', 'approved', 'confirmed', 'reschedule_requested'],
}
const TICK: Record<BookingAction, 'approve' | 'assign' | 'complete'> = { review: 'approve', approve: 'approve', confirm: 'approve', reject: 'approve', reschedule: 'approve', reopen: 'approve', cancel: 'approve', assign: 'assign', complete: 'complete' }
const SAID: Partial<Record<BookingAction, string>> = { review: 'is being reviewed', approve: 'is approved', confirm: 'is confirmed', reject: 'was not accepted', reschedule: 'was moved', reopen: 'keeps its date', complete: 'is completed: please share your feedback', cancel: 'was cancelled by the institute' }

/** Head office moves a booking on. Taking a date holds its slot, one at a time per day, so two approvals cannot both win it. */
export async function decideBooking(actor: Actor, rawId: string, raw: z.input<typeof decision>, on?: Tx) {
  const v = decision.parse(raw)
  assertCan(actor, TICK[v.action], 'campus')
  return sys(on, async (tx) => {
    const [b] = await tx.select().from(campusBookings).where(eq(campusBookings.id, uuid.parse(rawId))).for('update')
    if (!b) throw new Error('Booking not found')
    if (!FROM[v.action].includes(b.status)) throw new Error(`This booking is ${BOOKING_STATUS[b.status].toLowerCase()}: it cannot be changed that way now`)
    const patch: Partial<typeof campusBookings.$inferInsert> = { updatedAt: new Date(), decidedBy: actor.userId }
    if (v.note !== undefined && v.note !== null) patch.staffNote = v.note
    const assignedTo = v.assignedTo !== undefined ? v.assignedTo : b.assignedTo
    if (v.action === 'assign' || ((v.action === 'approve' || v.action === 'confirm' || v.action === 'reschedule') && can(actor, 'assign', 'campus'))) {
      if (v.branchId !== undefined) patch.branchId = v.branchId
      if (v.assignedTo !== undefined) patch.assignedTo = v.assignedTo
    }
    if (v.action === 'approve' || v.action === 'confirm' || v.action === 'reschedule') {
      const date = v.date ?? (v.action === 'reschedule' ? b.rescheduleDate ?? b.confirmedDate : b.confirmedDate ?? b.preferredDate)
      if (!date) throw new Error('Pick the date')
      const time = (v.time ?? b.confirmedTime ?? b.preferredTime) as SlotTime
      await noLock(tx, `campus-slot:${date}`)
      const problem = await slotProblem(tx, date, time, b.id, patch.assignedTo !== undefined ? patch.assignedTo ?? null : assignedTo)
      if (problem) throw new Error(problem)
      Object.assign(patch, { confirmedDate: date, confirmedTime: time, status: v.action === 'approve' ? 'approved' : 'confirmed', rescheduleDate: null, rescheduleReason: null })
    }
    if (v.action === 'assign' && patch.assignedTo && b.confirmedDate) {
      await noLock(tx, `campus-slot:${b.confirmedDate}`)
      const problem = await slotProblem(tx, b.confirmedDate, (b.confirmedTime ?? b.preferredTime) as SlotTime, b.id, patch.assignedTo)
      if (problem) throw new Error(problem)
    }
    if (v.action === 'review') patch.status = 'under_review'
    if (v.action === 'reopen') Object.assign(patch, { status: 'confirmed', rescheduleDate: null, rescheduleReason: null })
    if (v.action === 'cancel') patch.status = 'cancelled'
    if (v.action === 'reject') {
      if (!v.note) throw new Error('Write why, so the college can be told')
      patch.status = 'rejected'
    }
    if (v.action === 'complete') Object.assign(patch, { status: 'completed', completedAt: new Date(), studentsAttended: v.attended ?? b.studentsAttended })
    await tx.update(campusBookings).set(patch).where(eq(campusBookings.id, b.id))
    // the seminar goes with its booking: a new date moves it, a cancelled or refused booking stops its sign-ups
    if (b.eventId && v.action === 'reschedule' && patch.confirmedDate) await tx.update(events).set({ startsAt: seminarStart(patch.confirmedDate, patch.confirmedTime as SlotTime) }).where(eq(events.id, b.eventId))
    if (v.action === 'cancel' || v.action === 'reject') await closeSeminar(tx, b.eventId)
    await audit(tx, actor, { action: v.action, entity: 'campus_booking', entityId: b.id, before: { status: b.status, date: b.confirmedDate }, after: { status: patch.status ?? b.status, date: patch.confirmedDate ?? b.confirmedDate, assignedTo: patch.assignedTo } })
    const said = SAID[v.action]
    if (!said) return { collegeId: b.collegeId, notice: null }
    const date = patch.confirmedDate ?? b.confirmedDate
    const title = `Booking ${b.bookingNo} ${said}`
    const booked = v.action === 'approve' || v.action === 'confirm' || v.action === 'reschedule'
    const branchId = patch.branchId !== undefined ? patch.branchId : b.branchId, teamId = patch.assignedTo !== undefined ? patch.assignedTo : b.assignedTo
    const [team] = booked ? (await tx.execute<{ branch: string | null; who: string | null; phone: string | null }>(sql`select (select name from branches where id = ${branchId}::uuid) as branch, u.name as who, u.phone from (select 1) x left join users u on u.id = ${teamId}::uuid`)).rows : []
    const NEXT: Partial<Record<BookingAction, string>> = {
      approve: 'Your date is held. We will confirm it as soon as our team is settled.',
      confirm: 'You are all set. Please keep the venue ready for the day. We will remind you the day before.',
      reschedule: 'Your new date is booked.',
      complete: 'Thank you for hosting us. Please share your feedback under Feedback & Suggestions: it takes a minute.',
    }
    const body = [whatOf(b), date && patch.confirmedDate ? `Date: ${showDay(date)} (${SLOT_LABEL[(patch.confirmedTime ?? b.confirmedTime ?? b.preferredTime) as SlotTime]})` : null,
      booked && b.venue ? `Venue: ${b.venue}` : null, team?.who ? `From techcadd: ${team.who}${team.phone ? `, ${team.phone}` : ''}` : null, team?.branch ? `Branch: ${team.branch}` : null,
      v.note ? `Note from techcadd: ${v.note}` : null, NEXT[v.action] ?? null].filter(Boolean).join('\n')
    await tx.insert(campusNotices).values({ collegeId: b.collegeId, title, body, createdBy: actor.userId })
    return { collegeId: b.collegeId, notice: { title, body } }
  })
}

export type BookingRow = {
  id: string; bookingNo: string; collegeId: string; college: string; site: string | null; contact: string | null; contactPhone: string | null; contactEmail: string | null; activity: ActivityKind; programme: string | null; topic: string | null; preferredDate: string; alternateDate: string | null; preferredTime: SlotTime
  department: string | null; targetStudents: string | null; expectedStrength: number | null; semester: string | null; venue: string | null; requirements: string | null; status: BookingStatus; confirmedDate: string | null; confirmedTime: SlotTime | null; branchId: string | null; branch: string | null; assignedTo: string | null; assigned: string | null; assignedPhone: string | null
  staffNote: string | null; rescheduleDate: string | null; rescheduleReason: string | null; studentsAttended: number | null; eventId: string | null; eventToken: string | null; eventTitle: string | null; joined: number; certified: number; rating: number | null; createdAt: string; programmeId: string | null
}
const BOOKING_SQL = (where: ReturnType<typeof sql>) => sql`
  select b.*, c.name as college, c.site_host, k.name as contact, k.phone as contact_phone, k.email as contact_email, p.title as programme, br.name as branch, u.name as assigned, u.phone as assigned_phone,
    e.token as event_token, e.title as event_title, (select x.overall from campus_feedback x where x.booking_id = b.id) as rating,
    (select count(*)::int from event_participants q where q.event_id = b.event_id) as joined,
    (select count(*)::int from event_participants q where q.event_id = b.event_id and q.cert_no is not null) as certified
  from campus_bookings b join colleges c on c.id = b.college_id left join campus_contacts k on k.id = b.contact_id left join campus_programmes p on p.id = b.programme_id left join branches br on br.id = b.branch_id left join users u on u.id = b.assigned_to left join events e on e.id = b.event_id
  where ${where}`
const dateStr = (d: unknown) => (d == null ? null : typeof d === 'string' ? d.slice(0, 10) : new Date(d as Date).toISOString().slice(0, 10))
const toBooking = (r: Record<string, never>): BookingRow => ({
  id: r.id, bookingNo: r.booking_no, collegeId: r.college_id, college: r.college, site: r.site_host, contact: r.contact, contactPhone: r.contact_phone, contactEmail: r.contact_email, activity: r.activity, programme: r.programme, programmeId: r.programme_id, topic: r.topic, preferredDate: dateStr(r.preferred_date)!, alternateDate: dateStr(r.alternate_date), preferredTime: r.preferred_time,
  department: r.department, targetStudents: r.target_students, expectedStrength: r.expected_strength, semester: r.semester, venue: r.venue, requirements: r.requirements, status: r.status, confirmedDate: dateStr(r.confirmed_date), confirmedTime: r.confirmed_time, branchId: r.branch_id, branch: r.branch, assignedTo: r.assigned_to, assigned: r.assigned, assignedPhone: r.assigned_phone,
  staffNote: r.staff_note, rescheduleDate: dateStr(r.reschedule_date), rescheduleReason: r.reschedule_reason, studentsAttended: r.students_attended, eventId: r.event_id, eventToken: r.event_token, eventTitle: r.event_title, joined: r.joined, certified: r.certified, rating: r.rating, createdAt: iso(r.created_at)!,
})

export async function listBookings(actor: Actor, q: { status?: string | null; college?: string | null } = {}, on?: Tx): Promise<BookingRow[]> {
  assertCan(actor, 'read', 'campus')
  const status = q.status && q.status in BOOKING_STATUS ? q.status : null
  const college = q.college && uuid.safeParse(q.college).success ? q.college : null
  return sys(on, async (tx) => (await tx.execute<Record<string, never>>(sql`${BOOKING_SQL(sql`b.status <> 'draft' and (${status}::text is null or b.status = ${status}) and (${college}::uuid is null or b.college_id = ${college}::uuid)`)}
    order by (b.status in ('submitted', 'under_review', 'reschedule_requested')) desc, coalesce(b.confirmed_date, b.preferred_date) desc limit 2000`)).rows.map(toBooking))
}

/**
 * Runs a booking as a seminar: an event for this college with its QR sign-up link, made in the branch serving it. Those who
 * sign up become College Leads. The quiz and certificate design are set on the event, on Seminars & Workshops.
 */
export async function runAsSeminar(tx: Tx, actor: Actor, rawId: string) {
  assertCan(actor, 'approve', 'campus')
  assertCan(actor, 'create', 'event')
  const [b] = (await tx.execute<Record<string, never>>(BOOKING_SQL(sql`b.id = ${uuid.parse(rawId)}::uuid`))).rows
  if (!b) throw new Error('Booking not found')
  const row = toBooking(b)
  if (row.eventId) return row.eventId
  if (!['approved', 'confirmed'].includes(row.status) || !row.confirmedDate) throw new Error('Approve the booking and give it a date first')
  if (!row.branchId && !actor.branchId) throw new Error('Choose the branch that will run it first')
  const def = ACTIVITIES[row.activity]
  const id = await createEvent(tx, actor, {
    kind: def.event, title: `${row.topic || row.programme || def.label} — ${row.college}`.slice(0, 160), description: def.about, startsAt: seminarStart(row.confirmedDate, row.confirmedTime ?? row.preferredTime).toISOString(), endsAt: null, mode: 'offline', venue: row.venue ?? row.college, speaker: row.assigned ?? '',
    askMobile: true, askOrg: true, hasQuiz: false, quiz: [], passPercent: 60, quizMinutes: null, certificate: false, certFor: 'all', designId: null, closesAt: null, collegeId: row.collegeId, collegeLeads: true,
  }, { branchId: row.branchId ?? actor.branchId })
  await tx.update(campusBookings).set({ eventId: id, updatedAt: new Date() }).where(eq(campusBookings.id, row.id))
  return id
}

// ---- the calendar -----------------------------------------------------------------------------------------------------
export type DayState = 'available' | 'pending' | 'full' | 'mine'
/** A month as the portal shows it: nothing about other colleges, only whether a day can be asked for. */
export async function collegeCalendar(collegeId: string, month: string, on?: Tx): Promise<Record<string, { state: DayState; label?: string }>> {
  const m = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).parse(month)
  const from = `${m}-01`
  const cap = await dailyCapacity()
  return sys(on, async (tx) => {
    const to = (await tx.execute<{ d: string }>(sql`select (${from}::date + interval '1 month' - interval '1 day')::date::text as d`)).rows[0].d
    const closed = await tx.select({ day: campusBlockedDates.day }).from(campusBlockedDates).where(between(campusBlockedDates.day, from, to))
    const rows = (await tx.execute<{ d: string; status: BookingStatus; college_id: string; booking_no: string }>(sql`
      select coalesce(confirmed_date, preferred_date)::text as d, status, college_id, booking_no from campus_bookings
      where coalesce(confirmed_date, preferred_date) between ${from}::date and ${to}::date and status in ('submitted', 'under_review', 'approved', 'confirmed', 'reschedule_requested')`)).rows
    const out: Record<string, { state: DayState; label?: string }> = {}
    const held: Record<string, number> = {}
    for (const r of rows) {
      if (HOLDS_SLOT.includes(r.status)) held[r.d] = (held[r.d] ?? 0) + 1
      if (r.college_id === collegeId) out[r.d] = HOLDS_SLOT.includes(r.status) ? { state: 'mine', label: r.booking_no } : out[r.d] ?? { state: 'pending', label: r.booking_no }
    }
    for (const r of rows) if (!out[r.d] && !HOLDS_SLOT.includes(r.status)) out[r.d] = { state: 'pending' }
    for (const [d, c] of Object.entries(held)) if (c >= cap && out[d]?.state !== 'mine') out[d] = { state: 'full' }
    for (const c of closed) out[c.day] = { state: 'full', label: 'Not available' }
    return out
  })
}

/** The master calendar: every booking of the month with its college, and the closed dates. */
export async function masterCalendar(actor: Actor, month: string, on?: Tx) {
  assertCan(actor, 'read', 'campus')
  const m = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).parse(month)
  const from = `${m}-01`
  return sys(on, async (tx) => {
    const to = (await tx.execute<{ d: string }>(sql`select (${from}::date + interval '1 month' - interval '1 day')::date::text as d`)).rows[0].d
    const bookings = (await tx.execute<Record<string, never>>(BOOKING_SQL(sql`coalesce(b.confirmed_date, b.preferred_date) between ${from}::date and ${to}::date and b.status not in ('draft', 'cancelled', 'rejected')`))).rows.map(toBooking)
    const closed = await tx.select({ day: campusBlockedDates.day, reason: campusBlockedDates.reason }).from(campusBlockedDates).where(between(campusBlockedDates.day, from, to))
    // every seminar and workshop of the month, whether or not a college booked it: the calendar draws them apart from bookings
    const seminars = (await tx.execute<{ id: string; title: string; kind: EventKind; day: string; at: string; college: string | null; joined: number }>(sql`
      select e.id, e.title, e.kind, to_char(e.starts_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD') as day, to_char(e.starts_at at time zone 'Asia/Kolkata', 'FMHH12:MI am') as at, c.name as college,
        (select count(*)::int from event_participants p where p.event_id = e.id) as joined
      from events e left join colleges c on c.id = e.college_id
      where (e.starts_at at time zone 'Asia/Kolkata')::date between ${from}::date and ${to}::date order by e.starts_at limit 500`)).rows
    return { bookings, closed, capacity: await dailyCapacity(), seminars }
  })
}

export async function setBlockedDate(actor: Actor, rawDay: string, reason: string | null, on?: Tx) {
  assertCan(actor, 'plan', 'campus')
  const d = day.parse(rawDay)
  await sys(on, async (tx) => {
    if (reason === null) await tx.delete(campusBlockedDates).where(eq(campusBlockedDates.day, d))
    else {
      const why = z.string().trim().min(2, 'Write why the date is closed').max(200).parse(reason)
      await tx.insert(campusBlockedDates).values({ day: d, reason: why, createdBy: actor.userId }).onConflictDoUpdate({ target: campusBlockedDates.day, set: { reason: why } })
    }
    await audit(tx, actor, { action: reason === null ? 'open_date' : 'close_date', entity: 'campus_calendar', after: { day: d, reason } })
  })
}

// ---- placement, catalogue, documents, notices --------------------------------------------------------------------------
const driveInput = z.object({
  collegeId: z.preprocess((v) => v || null, uuid.nullable()).optional(),
  company: z.string().trim().min(2, 'Write the company').max(160), jobRole: z.string().trim().min(2, 'Write the job role').max(160),
  qualification: opt(200), eligibleBranches: opt(300), batch: opt(60), minScore: opt(60), ctc: opt(80), location: opt(160), selectionProcess: opt(1000), description: opt(4000), deadline: optDay, driveDate: optDay, interviewSchedule: opt(2000), results: opt(4000), isPublished: z.boolean().optional(),
})
export type DriveInput = z.input<typeof driveInput>
export async function saveDrive(actor: Actor, id: string | null, raw: DriveInput, on?: Tx) {
  assertCan(actor, 'create', 'campus')
  const v = driveInput.parse(raw)
  return sys(on, async (tx) => {
    const values = { ...v, collegeId: v.collegeId ?? null, qualification: v.qualification ?? null, eligibleBranches: v.eligibleBranches ?? null, batch: v.batch ?? null, minScore: v.minScore ?? null, ctc: v.ctc ?? null, location: v.location ?? null, selectionProcess: v.selectionProcess ?? null, description: v.description ?? null, deadline: v.deadline ?? null, driveDate: v.driveDate ?? null, interviewSchedule: v.interviewSchedule ?? null, results: v.results ?? null, isPublished: v.isPublished ?? true }
    if (id) {
      const r = await tx.update(campusDrives).set(values).where(eq(campusDrives.id, uuid.parse(id))).returning({ id: campusDrives.id })
      if (!r.length) throw new Error('Placement drive not found')
    } else {
      const [row] = await tx.insert(campusDrives).values({ ...values, createdBy: actor.userId }).returning({ id: campusDrives.id })
      id = row.id
      await tx.insert(campusNotices).values({ collegeId: values.collegeId, title: `New placement drive: ${v.company}`, body: `${v.jobRole}${v.deadline ? ` · register by ${v.deadline}` : ''}`, createdBy: actor.userId })
    }
    await audit(tx, actor, { action: 'save', entity: 'campus_drive', entityId: id!, after: { company: v.company, jobRole: v.jobRole, isPublished: values.isPublished } })
    return id!
  })
}

/** The drive's student registration link: an event whose page takes the students' details. */
export async function driveRegistrationLink(tx: Tx, actor: Actor, rawId: string) {
  assertCan(actor, 'create', 'campus')
  assertCan(actor, 'create', 'event')
  const [d] = await tx.select().from(campusDrives).where(eq(campusDrives.id, uuid.parse(rawId))).for('update')
  if (!d) throw new Error('Placement drive not found')
  if (d.eventId) return d.eventId
  const id = await createEvent(tx, actor, {
    kind: 'other', title: `Placement drive: ${d.company} — ${d.jobRole}`.slice(0, 160), description: [d.description, d.qualification && `Qualification: ${d.qualification}`, d.eligibleBranches && `Eligible branches: ${d.eligibleBranches}`, d.batch && `Batch: ${d.batch}`, d.minScore && `Minimum: ${d.minScore}`, d.ctc && `CTC: ${d.ctc}`, d.location && `Location: ${d.location}`].filter(Boolean).join('\n').slice(0, 3000), startsAt: new Date(`${d.driveDate ?? d.deadline ?? todayIST()}T10:00:00+05:30`).toISOString(), endsAt: null, mode: 'offline', venue: d.location ?? '', speaker: '',
    askMobile: true, askOrg: true, hasQuiz: false, quiz: [], passPercent: 60, quizMinutes: null, certificate: false, certFor: 'all', designId: null, closesAt: d.deadline ? new Date(`${d.deadline}T23:59:00+05:30`).toISOString() : null, collegeId: d.collegeId, collegeLeads: false,
  }, { branchId: actor.branchId })
  await tx.update(campusDrives).set({ eventId: id }).where(eq(campusDrives.id, d.id))
  return id
}

export type DriveRow = typeof campusDrives.$inferSelect & { college: string | null; token: string | null; registered: number }
const toDrive = (r: Record<string, never>): DriveRow => ({
  id: r.id, collegeId: r.college_id, company: r.company, jobRole: r.job_role, qualification: r.qualification, eligibleBranches: r.eligible_branches, batch: r.batch, minScore: r.min_score, ctc: r.ctc, location: r.location, selectionProcess: r.selection_process, description: r.description, deadline: dateStr(r.deadline), driveDate: dateStr(r.drive_date), interviewSchedule: r.interview_schedule, results: r.results, eventId: r.event_id, isPublished: r.is_published, createdBy: r.created_by, createdAt: r.created_at,
  college: r.college, token: r.token, registered: r.registered,
})
const DRIVE_SQL = (where: ReturnType<typeof sql>) => sql`select d.*, c.name as college, e.token, (select count(*)::int from event_participants p where p.event_id = d.event_id) as registered from campus_drives d left join colleges c on c.id = d.college_id left join events e on e.id = d.event_id where ${where} order by coalesce(d.drive_date, d.deadline) desc nulls last, d.created_at desc limit 500`
export async function listDrives(actor: Actor, on?: Tx) {
  assertCan(actor, 'read', 'campus')
  return sys(on, async (tx) => (await tx.execute<Record<string, never>>(DRIVE_SQL(sql`true`))).rows.map(toDrive))
}

const programmeInput = z.object({
  domain: z.string().trim().min(2, 'Write the domain').max(100), title: z.string().trim().min(2, 'Write the programme').max(160), description: opt(2000), outcomes: opt(2000), duration: opt(80), audience: opt(200), prerequisites: opt(500),
  mode: z.enum(['online', 'offline', 'both']), certificate: z.boolean(), isActive: z.boolean().optional(),
})
export type ProgrammeInput = z.input<typeof programmeInput>
export async function saveProgramme(actor: Actor, id: string | null, raw: ProgrammeInput, on?: Tx) {
  assertCan(actor, 'create', 'campus')
  const v = programmeInput.parse(raw)
  return sys(on, async (tx) => {
    const [dup] = await tx.select({ id: campusProgrammes.id }).from(campusProgrammes).where(sql`lower(${campusProgrammes.domain}) = lower(${v.domain}) and lower(${campusProgrammes.title}) = lower(${v.title}) and (${id}::uuid is null or ${campusProgrammes.id} <> ${id}::uuid)`)
    if (dup) throw new Error('This programme is already in that domain')
    const values = { domain: v.domain, title: v.title, description: v.description ?? null, outcomes: v.outcomes ?? null, duration: v.duration ?? null, audience: v.audience ?? null, prerequisites: v.prerequisites ?? null, mode: v.mode, certificate: v.certificate, isActive: v.isActive ?? true }
    if (id) {
      const r = await tx.update(campusProgrammes).set(values).where(eq(campusProgrammes.id, uuid.parse(id))).returning({ id: campusProgrammes.id })
      if (!r.length) throw new Error('Programme not found')
      return id
    }
    const [row] = await tx.insert(campusProgrammes).values(values).returning({ id: campusProgrammes.id })
    return row.id
  })
}
export type ProgrammeRow = typeof campusProgrammes.$inferSelect
export const listProgrammes = (on?: Tx, activeOnly = false) => sys(on, (tx) => tx.select().from(campusProgrammes).where(activeOnly ? eq(campusProgrammes.isActive, true) : sql`true`).orderBy(campusProgrammes.domain, campusProgrammes.title))

export const MAX_DOC_BYTES = 8 * 1024 * 1024
export type DocumentRow = { id: string; kind: DocKind; title: string; fileName: string; mime: string; size: number; collegeId: string | null; college: string | null; bookingId: string | null; bookingNo: string | null; createdAt: string }
const DOC_COLS = sql`d.id, d.kind, d.title, d.file_name, d.mime, d.size, d.college_id, c.name as college, d.booking_id, b.booking_no, d.created_at`
const toDoc = (r: Record<string, never>): DocumentRow => ({ id: r.id, kind: r.kind, title: r.title, fileName: r.file_name, mime: r.mime, size: r.size, collegeId: r.college_id, college: r.college, bookingId: r.booking_id, bookingNo: r.booking_no, createdAt: iso(r.created_at)! })
const docInput = z.object({ title: z.string().trim().min(2, 'Write what the document is').max(160), kind: z.enum(Object.keys(DOC_KINDS) as [DocKind, ...DocKind[]]), collegeId: z.preprocess((v) => v || null, uuid.nullable()).optional(), bookingId: z.preprocess((v) => v || null, uuid.nullable()).optional() })

export async function addDocument(actor: Actor, raw: z.input<typeof docInput>, file: { fileName: string; mime: string; bytes: Buffer }, on?: Tx) {
  assertCan(actor, 'create', 'campus')
  const v = docInput.parse(raw)
  if (file.bytes.length > MAX_DOC_BYTES) throw new Error('The file must be 8 MB or smaller')
  return sys(on, async (tx) => {
    let collegeId = v.collegeId ?? null
    if (v.bookingId) {
      const [b] = await tx.select({ collegeId: campusBookings.collegeId }).from(campusBookings).where(eq(campusBookings.id, v.bookingId))
      if (!b) throw new Error('Booking not found')
      collegeId = b.collegeId
    }
    const [d] = await tx.insert(campusDocuments).values({ title: v.title, kind: v.kind, collegeId, bookingId: v.bookingId ?? null, fileName: file.fileName, mime: file.mime, size: file.bytes.length, data: file.bytes, createdBy: actor.userId }).returning({ id: campusDocuments.id })
    await tx.insert(campusNotices).values({ collegeId, title: `New document: ${v.title}`, body: DOC_KINDS[v.kind], createdBy: actor.userId })
    await audit(tx, actor, { action: 'create', entity: 'campus_document', entityId: d.id, after: { title: v.title, collegeId } })
    return d.id
  })
}
export async function deleteDocument(actor: Actor, rawId: string, on?: Tx) {
  assertCan(actor, 'create', 'campus')
  await sys(on, async (tx) => {
    const r = await tx.delete(campusDocuments).where(eq(campusDocuments.id, uuid.parse(rawId))).returning({ title: campusDocuments.title })
    if (!r.length) throw new Error('Document not found')
    await audit(tx, actor, { action: 'delete', entity: 'campus_document', entityId: rawId, before: { title: r[0].title } })
  })
}
export async function listDocuments(actor: Actor, on?: Tx) {
  assertCan(actor, 'read', 'campus')
  return sys(on, async (tx) => (await tx.execute<Record<string, never>>(sql`select ${DOC_COLS} from campus_documents d left join colleges c on c.id = d.college_id left join campus_bookings b on b.id = d.booking_id order by d.created_at desc limit 500`)).rows.map(toDoc))
}
/** A document's file: for staff with the tick, or a contact of its college (a document for every college: any active contact). */
export async function documentFile(viewer: { actor: Actor; contact: Contact | null }, rawId: string, on?: Tx) {
  if (!uuid.safeParse(rawId).success) return null
  return sys(on, async (tx) => {
    const [d] = await tx.select().from(campusDocuments).where(eq(campusDocuments.id, rawId))
    if (!d) return null
    const staff = viewer.actor.role !== 'campus_contact' && can(viewer.actor, 'read', 'campus')
    const own = viewer.contact?.status === 'active' && (!d.collegeId || d.collegeId === viewer.contact.collegeId)
    return staff || own ? { name: d.fileName, mime: d.mime, data: d.data } : null
  })
}

/** The attendance sheet of a booking's seminar (name, college, score, certificate): staff, or a contact of that college. */
export async function attendanceSheet(viewer: { actor: Actor; contact: Contact | null }, rawId: string, on?: Tx) {
  if (!uuid.safeParse(rawId).success) return null
  return sys(on, async (tx) => {
    const [b] = await tx.select({ eventId: campusBookings.eventId, no: campusBookings.bookingNo, collegeId: campusBookings.collegeId }).from(campusBookings).where(eq(campusBookings.id, rawId))
    if (!b?.eventId) return null
    const staff = viewer.actor.role !== 'campus_contact' && can(viewer.actor, 'read', 'campus')
    if (!staff && !(viewer.contact?.status === 'active' && viewer.contact.collegeId === b.collegeId)) return null
    const rows = (await tx.execute<{ name: string; organisation: string | null; score: number | null; total: number | null; passed: boolean | null; cert_no: string | null; created_at: Date }>(sql`select name, organisation, score, total, passed, cert_no, created_at from event_participants where event_id = ${b.eventId} order by lower(name)`)).rows
    return { bookingNo: b.no, rows: rows.map((r) => [r.name, r.organisation ?? '', r.total == null ? '' : `${r.score} / ${r.total}`, r.passed == null ? '' : r.passed ? 'Yes' : 'No', r.cert_no ?? '', new Date(r.created_at).toISOString().slice(0, 10)]) }
  })
}

export async function postNotice(actor: Actor, raw: { collegeId?: string | null; title: string; body?: string | null }, on?: Tx) {
  assertCan(actor, 'create', 'campus')
  const v = z.object({ collegeId: z.preprocess((x) => x || null, uuid.nullable()).optional(), title: z.string().trim().min(3, 'Write the title').max(160), body: opt(2000) }).parse(raw)
  return sys(on, async (tx) => {
    const [row] = await tx.insert(campusNotices).values({ collegeId: v.collegeId ?? null, title: v.title, body: v.body ?? null, createdBy: actor.userId }).returning({ id: campusNotices.id })
    await audit(tx, actor, { action: 'create', entity: 'campus_notice', entityId: row.id, after: { title: v.title, collegeId: v.collegeId } })
    return { id: row.id, collegeId: v.collegeId ?? null, title: v.title, body: v.body ?? '' }
  })
}
export async function deleteNotice(actor: Actor, rawId: string, on?: Tx) {
  assertCan(actor, 'create', 'campus')
  await sys(on, (tx) => tx.delete(campusNotices).where(eq(campusNotices.id, uuid.parse(rawId))))
}
export type NoticeRow = { id: string; title: string; body: string | null; collegeId: string | null; college: string | null; createdAt: string }
export async function listNotices(actor: Actor, on?: Tx): Promise<NoticeRow[]> {
  assertCan(actor, 'read', 'campus')
  return sys(on, async (tx) => (await tx.execute<Record<string, never>>(sql`select n.*, c.name as college from campus_notices n left join colleges c on c.id = n.college_id order by n.created_at desc limit 300`)).rows.map((r) => ({ id: r.id, title: r.title, body: r.body, collegeId: r.college_id, college: r.college, createdAt: iso(r.created_at)! })))
}

// ---- messages & feedback ------------------------------------------------------------------------------------------------
export type MessageRow = { id: string; collegeId: string; college: string; contact: string | null; kind: 'suggestion' | 'support'; subject: string; body: string; reply: string | null; repliedAt: string | null; createdAt: string }
const toMessage = (r: Record<string, never>): MessageRow => ({ id: r.id, collegeId: r.college_id, college: r.college, contact: r.contact, kind: r.kind, subject: r.subject, body: r.body, reply: r.reply, repliedAt: iso(r.replied_at), createdAt: iso(r.created_at)! })
const MSG_SQL = (where: ReturnType<typeof sql>) => sql`select m.*, c.name as college, k.name as contact from campus_messages m join colleges c on c.id = m.college_id left join campus_contacts k on k.id = m.contact_id where ${where} order by (m.replied_at is null) desc, m.created_at desc limit 500`
export async function listMessages(actor: Actor, on?: Tx) {
  assertCan(actor, 'read', 'campus')
  return sys(on, async (tx) => (await tx.execute<Record<string, never>>(MSG_SQL(sql`true`))).rows.map(toMessage))
}
export async function replyMessage(actor: Actor, rawId: string, reply: string, on?: Tx) {
  assertCan(actor, 'update', 'campus')
  const text = z.string().trim().min(2, 'Write the answer').max(2000).parse(reply)
  return sys(on, async (tx) => {
    const [m] = await tx.update(campusMessages).set({ reply: text, repliedBy: actor.userId, repliedAt: new Date() }).where(eq(campusMessages.id, uuid.parse(rawId))).returning()
    if (!m) throw new Error('Message not found')
    const title = `Answer to: ${m.subject}`
    await tx.insert(campusNotices).values({ collegeId: m.collegeId, title, body: text, createdBy: actor.userId })
    await audit(tx, actor, { action: 'reply', entity: 'campus_message', entityId: m.id })
    return { collegeId: m.collegeId, notice: { title, body: text } }
  })
}
export type FeedbackRow = { id: string; bookingNo: string; college: string; activity: ActivityKind; overall: number; content: number; speaker: number; interactive: number; wouldRepeat: boolean; suggestions: string | null; createdAt: string }
export async function listFeedback(actor: Actor, on?: Tx): Promise<FeedbackRow[]> {
  assertCan(actor, 'read', 'campus')
  return sys(on, async (tx) => (await tx.execute<Record<string, never>>(sql`select f.*, b.booking_no, b.activity, c.name as college from campus_feedback f join campus_bookings b on b.id = f.booking_id join colleges c on c.id = f.college_id order by f.created_at desc limit 500`)).rows.map((r) => ({ id: r.id, bookingNo: r.booking_no, college: r.college, activity: r.activity, overall: r.overall, content: r.content, speaker: r.speaker, interactive: r.interactive, wouldRepeat: r.would_repeat, suggestions: r.suggestions, createdAt: iso(r.created_at)! })))
}

const rate = z.coerce.number().int().min(1, 'Give every question a rating').max(5)
const feedbackInput = z.object({ overall: rate, content: rate, speaker: rate, interactive: rate, wouldRepeat: z.boolean(), suggestions: opt(2000) })
export type FeedbackInput = z.input<typeof feedbackInput>
export async function submitFeedback(contact: Contact, rawId: string, raw: FeedbackInput, on?: Tx) {
  const v = feedbackInput.parse(raw)
  return sys(on, async (tx) => {
    const [b] = await tx.select({ id: campusBookings.id, status: campusBookings.status }).from(campusBookings).where(and(eq(campusBookings.id, uuid.parse(rawId)), eq(campusBookings.collegeId, contact.collegeId)))
    if (!b) throw new Error('Booking not found')
    if (b.status !== 'completed') throw new Error('Feedback opens once the activity is completed')
    const r = await tx.insert(campusFeedback).values({ bookingId: b.id, collegeId: contact.collegeId, contactId: contact.id, overall: v.overall, content: v.content, speaker: v.speaker, interactive: v.interactive, wouldRepeat: v.wouldRepeat, suggestions: v.suggestions ?? null }).onConflictDoNothing().returning({ id: campusFeedback.id })
    if (!r.length) throw new Error('Feedback for this activity was already given')
    return { staff: { title: `Feedback from ${contact.name}`, details: `Overall rating: ${v.overall} out of 5${v.suggestions ? `\n${v.suggestions}` : ''}` } }
  })
}
export async function sendMessage(contact: Contact, raw: { kind: 'suggestion' | 'support'; subject: string; body: string }, on?: Tx) {
  const v = z.object({ kind: z.enum(['suggestion', 'support']), subject: z.string().trim().min(3, 'Write a subject').max(160), body: z.string().trim().min(3, 'Write the message').max(3000) }).parse(raw)
  await sys(on, (tx) => tx.insert(campusMessages).values({ collegeId: contact.collegeId, contactId: contact.id, ...v }))
  return { staff: { title: `${v.kind === 'support' ? 'Support request' : 'Suggestion'} from ${contact.name}`, details: v.subject } }
}

// ---- the portal (the signed-in contact's own college only) ----------------------------------------------------------------
/** A contact changes the profile: their own details at once; the college's wait for head office. */
export async function updateProfile(contact: Contact, raw: { me: { name: string; designation?: string | null; department?: string | null; phone: string }; college: CollegeInput }, on?: Tx) {
  const me = z.object({ name: z.string().trim().min(2, 'Write your name').max(100).regex(NAME, 'Write your name in letters only'), designation: opt(100), department: opt(100), phone: z.string().trim().refine(isValidPhone, 'Enter a 10-digit mobile number') }).parse(raw.me)
  const col = collegeInput.parse(raw.college)
  return sys(on, async (tx) => {
    const phone = normalizePhone(me.phone)
    await tx.update(campusContacts).set({ name: me.name, designation: me.designation ?? null, department: me.department ?? null, phone }).where(eq(campusContacts.id, contact.id))
    await tx.update(users).set({ name: me.name, phone }).where(eq(users.id, contact.userId))
    const [c] = await tx.select().from(colleges).where(eq(colleges.id, contact.collegeId))
    const now = collegeValues(col), was: Record<string, unknown> = c
    const changed = Object.entries(now).some(([k, x]) => k !== 'website' && (was[k] ?? null) !== (x ?? null))
    await tx.update(colleges).set({ pendingChanges: changed ? { ...col, requestedBy: contact.name } : null, updatedAt: new Date() }).where(eq(colleges.id, c.id))
    await tx.insert(auditLogs).values({ userId: contact.userId, action: 'update', entity: 'college_profile', entityId: c.id, after: { changed } as never })
    return { waiting: changed }
  })
}

/** Everything the portal shows, for this login's own college. Null when the account or its college is switched off. */
export async function portalData(userId: string, on?: Tx) {
  const contact = await contactOf(userId, on)
  if (!contact || contact.status !== 'active') return null
  return sys(on, async (tx) => {
    const collegeId = contact.collegeId
    const [c] = (await tx.execute<Record<string, never>>(COLLEGE_SQL(sql`c.id = ${collegeId}::uuid`))).rows
    if (!c) return null
    const college = toCollege(c)
    const [manager] = college.managerId ? await tx.select({ name: users.name, phone: users.phone, email: users.email }).from(users).where(eq(users.id, college.managerId)) : []
    const bookings = (await tx.execute<Record<string, never>>(sql`${BOOKING_SQL(sql`b.college_id = ${collegeId}::uuid`)} order by b.created_at desc limit 500`)).rows.map(toBooking)
    const feedbackGiven = new Set((await tx.select({ id: campusFeedback.bookingId }).from(campusFeedback).where(eq(campusFeedback.collegeId, collegeId))).map((f) => f.id))
    const drives = (await tx.execute<Record<string, never>>(DRIVE_SQL(sql`d.is_published and (d.college_id is null or d.college_id = ${collegeId}::uuid)`))).rows.map(toDrive)
    const docs = (await tx.execute<Record<string, never>>(sql`select ${DOC_COLS} from campus_documents d left join colleges c on c.id = d.college_id left join campus_bookings b on b.id = d.booking_id where d.college_id = ${collegeId}::uuid or d.college_id is null order by d.created_at desc limit 300`)).rows.map(toDoc)
    const notices = (await tx.select({ id: campusNotices.id, title: campusNotices.title, body: campusNotices.body, collegeId: campusNotices.collegeId, createdAt: campusNotices.createdAt }).from(campusNotices).where(sql`${campusNotices.collegeId} is null or ${campusNotices.collegeId} = ${collegeId}`).orderBy(desc(campusNotices.createdAt)).limit(100))
    const messages = (await tx.execute<Record<string, never>>(MSG_SQL(sql`m.college_id = ${collegeId}::uuid`))).rows.map(toMessage)
    const programmes = await tx.select().from(campusProgrammes).where(eq(campusProgrammes.isActive, true)).orderBy(campusProgrammes.domain, campusProgrammes.title)
    const seen = contact.noticesSeenAt
    return {
      contact: { id: contact.id, name: contact.name, email: contact.email, phone: contact.phone, designation: contact.designation, department: contact.department, typeLabel: contactLabel(contact) },
      college: { ...college, createdAt: iso(college.createdAt)!, updatedAt: iso(college.updatedAt)! }, manager: manager ?? null,
      bookings: bookings.map((b) => ({ ...b, feedbackGiven: feedbackGiven.has(b.id) })),
      drives: drives.map((d) => ({ ...d, createdAt: iso(d.createdAt)! })), docs,
      notices: notices.map((x) => ({ ...x, createdAt: x.createdAt.toISOString(), isNew: !seen || x.createdAt > seen })), messages,
      programmes: programmes.map((p) => ({ ...p, createdAt: p.createdAt.toISOString() })),
      calendar: await collegeCalendar(collegeId, todayIST().slice(0, 7), tx),
    }
  })
}
export type PortalData = NonNullable<Awaited<ReturnType<typeof portalData>>>

export const markNoticesSeen = (contact: Contact, on?: Tx) => sys(on, (tx) => tx.update(campusContacts).set({ noticesSeenAt: new Date() }).where(eq(campusContacts.id, contact.id)))

// ---- reports ------------------------------------------------------------------------------------------------------------
export async function campusReports(actor: Actor, on?: Tx) {
  assertCan(actor, 'read', 'campus')
  return sys(on, async (tx) => {
    const q = async (s: ReturnType<typeof sql>) => (await tx.execute<Record<string, string | number | null>>(s)).rows
    return {
      monthly: await q(sql`select to_char(coalesce(confirmed_date, preferred_date), 'YYYY-MM') as month, count(*) filter (where status = 'completed')::int as completed, count(*) filter (where status in ('approved', 'confirmed', 'reschedule_requested'))::int as upcoming, count(*) filter (where status in ('submitted', 'under_review'))::int as waiting, coalesce(sum(students_attended) filter (where status = 'completed'), 0)::int as students from campus_bookings where status <> 'draft' group by 1 order by 1 desc limit 24`),
      activity: await q(sql`select activity, count(*)::int as total, count(*) filter (where status = 'completed')::int as completed, coalesce(sum(students_attended), 0)::int as students from campus_bookings where status <> 'draft' group by 1 order by 2 desc`),
      department: await q(sql`select coalesce(nullif(trim(department), ''), 'Not given') as department, count(*)::int as total, coalesce(sum(students_attended), 0)::int as students from campus_bookings where status <> 'draft' group by 1 order by 2 desc limit 30`),
      location: await q(sql`select coalesce(br.name, 'No branch yet') as branch, count(*)::int as total, count(*) filter (where b.status = 'completed')::int as completed, coalesce(sum(b.students_attended), 0)::int as students, round(avg(f.overall), 1)::float as rating from campus_bookings b left join branches br on br.id = b.branch_id left join campus_feedback f on f.booking_id = b.id where b.status <> 'draft' group by 1 order by 2 desc`),
      contact: await q(sql`select k.name, c.name as college, count(b.id)::int as total, count(b.id) filter (where b.status = 'completed')::int as completed from campus_contacts k join colleges c on c.id = k.college_id left join campus_bookings b on b.contact_id = k.id and b.status <> 'draft' group by k.id, k.name, c.name having count(b.id) > 0 order by 3 desc limit 50`),
      feedback: (await q(sql`select round(avg(overall), 1)::float as overall, round(avg(content), 1)::float as content, round(avg(speaker), 1)::float as speaker, round(avg(interactive), 1)::float as interactive, count(*)::int as total, count(*) filter (where would_repeat)::int as repeat from campus_feedback`))[0],
      leads: (await q(sql`select count(*)::int as total, count(*) filter (where quiz_total is not null)::int as quiz, count(*) filter (where quiz_passed)::int as passed, count(*) filter (where enquiry_id is not null)::int as placed, count(*) filter (where branch_id is null)::int as waiting from college_leads`))[0],
    }
  })
}
export type CampusReports = Awaited<ReturnType<typeof campusReports>>

/** Everything about one college, for its page: the same rows as the tabs, for this college only. Null when there is no such college. */
export async function collegeDetail(actor: Actor, rawId: string, on?: Tx) {
  assertCan(actor, 'read', 'campus')
  const parsed = uuid.safeParse(rawId)
  if (!parsed.success) return null
  const id = parsed.data
  return sys(on, async (tx) => {
    const [row] = (await tx.execute<Record<string, never>>(COLLEGE_SQL(sql`c.id = ${id}::uuid`))).rows
    if (!row) return null
    const contacts = await listContacts(actor, tx, id)
    const bookings = (await tx.execute<Record<string, never>>(sql`${BOOKING_SQL(sql`b.college_id = ${id}::uuid and b.status <> 'draft'`)}
      order by (b.status in ('submitted', 'under_review', 'reschedule_requested')) desc, coalesce(b.confirmed_date, b.preferred_date) desc limit 500`)).rows.map(toBooking)
    const seminars = (await tx.execute<{ id: string; title: string; kind: EventKind; starts_at: Date; day: string; venue: string | null; token: string; has_quiz: boolean; is_open: boolean; closes_at: Date | null; booking_no: string | null; joined: number; certified: number; leads: number }>(sql`
      select e.id, e.title, e.kind, e.starts_at, to_char(e.starts_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD') as day, e.venue, e.token, e.has_quiz, e.is_open, e.closes_at, b.booking_no,
        (select count(*)::int from event_participants p where p.event_id = e.id) as joined,
        (select count(*)::int from event_participants p where p.event_id = e.id and p.cert_no is not null) as certified,
        (select count(*)::int from college_leads l where l.event_id = e.id) as leads
      from events e left join campus_bookings b on b.event_id = e.id
      where e.college_id = ${id}::uuid or b.college_id = ${id}::uuid order by e.starts_at desc limit 300`)).rows
    const drives = (await tx.execute<Record<string, never>>(DRIVE_SQL(sql`d.college_id is null or d.college_id = ${id}::uuid`))).rows.map(toDrive)
    const documents = (await tx.execute<Record<string, never>>(sql`select ${DOC_COLS} from campus_documents d left join colleges c on c.id = d.college_id left join campus_bookings b on b.id = d.booking_id where d.college_id = ${id}::uuid order by d.created_at desc limit 300`)).rows.map(toDoc)
    const messages = (await tx.execute<Record<string, never>>(MSG_SQL(sql`m.college_id = ${id}::uuid`))).rows.map(toMessage)
    const feedback = (await tx.execute<Record<string, never>>(sql`select f.*, b.booking_no, b.activity from campus_feedback f join campus_bookings b on b.id = f.booking_id where f.college_id = ${id}::uuid order by f.created_at desc limit 300`)).rows
    const notices = await tx.select({ id: campusNotices.id, title: campusNotices.title, body: campusNotices.body, createdAt: campusNotices.createdAt }).from(campusNotices).where(eq(campusNotices.collegeId, id)).orderBy(desc(campusNotices.createdAt)).limit(100)
    return {
      college: toCollege(row), contacts, bookings,
      seminars: seminars.map((s) => ({ id: s.id, title: s.title, kindLabel: EVENT_LABEL[s.kind], startsAt: iso(s.starts_at)!, day: s.day, venue: s.venue, token: s.token, hasQuiz: s.has_quiz, open: s.is_open && (!s.closes_at || new Date(s.closes_at) > new Date()), bookingNo: s.booking_no, joined: s.joined, certified: s.certified, leads: s.leads })),
      drives: drives.map((x) => ({ id: x.id, company: x.company, jobRole: x.jobRole, college: x.college, ctc: x.ctc, deadline: x.deadline, driveDate: x.driveDate, registered: x.registered })),
      documents, messages,
      feedback: feedback.map((r) => ({ id: r.id as string, bookingNo: r.booking_no as string, activity: r.activity as ActivityKind, overall: r.overall as number, content: r.content as number, speaker: r.speaker as number, suggestions: r.suggestions as string | null, createdAt: iso(r.created_at)! })),
      notices: notices.map((x) => ({ ...x, createdAt: x.createdAt.toISOString() })),
    }
  })
}
export type CollegeDetail = NonNullable<Awaited<ReturnType<typeof collegeDetail>>>

/** The bell in the panel: what is waiting on Campus Connect, for those whose tick lets them act on it. */
export async function campusAlerts(actor: Actor, on?: Tx): Promise<{ label: string; count: number; tone: 'amber' | 'red'; goTo: string; href: string }[]> {
  if (!can(actor, 'read', 'campus')) return []
  const c = await sys(on, async (tx) => {
    const [r] = (await tx.execute<Record<string, string>>(sql`select
      (select count(*) from campus_contacts where status = 'pending') as accounts,
      (select count(*) from campus_bookings where status in ('submitted', 'under_review', 'reschedule_requested')) as bookings,
      (select count(*) from campus_bookings where status in ('approved', 'confirmed') and coalesce(confirmed_date, preferred_date) < ${todayIST()}::date) as overdue,
      (select count(*) from campus_messages where replied_at is null) as messages,
      (select count(*) from colleges where pending_changes is not null) as profiles`)).rows
    return r
  })
  const row = (show: boolean, label: string, count: unknown, tone: 'amber' | 'red', tab: string) => (show && n(count) > 0 ? [{ label, count: n(count), tone, goTo: 'Campus Connect', href: `/campus-connect?tab=${tab}` }] : [])
  return [
    ...row(can(actor, 'staff', 'campus'), 'College sign-ups waiting to be verified', c.accounts, 'red', 'requests'),
    ...row(can(actor, 'approve', 'campus'), 'College bookings waiting for an answer', c.bookings, 'red', 'bookings'),
    ...row(can(actor, 'complete', 'campus'), 'College activities past their date, to mark completed', c.overdue, 'amber', 'bookings'),
    ...row(can(actor, 'update', 'campus'), 'College messages waiting for a reply', c.messages, 'amber', 'inbox'),
    ...row(can(actor, 'update', 'campus'), 'College profile changes to check', c.profiles, 'amber', 'colleges'),
  ]
}

/**
 * The reminders due today, made once each (the notice itself is the record): the day before a confirmed activity, and two
 * days after one that has had no feedback (only for a fortnight, so old activities are not chased).
 */
export async function campusRemindersDue(tx: Tx) {
  const today = todayIST()
  const out: { collegeId: string; title: string; body: string; trainer: { name: string; email: string } | null }[] = []
  const add = async (r: (typeof out)[number]) => {
    const [seen] = (await tx.execute(sql`select 1 from campus_notices where college_id = ${r.collegeId}::uuid and title = ${r.title} limit 1`)).rows
    if (seen) return
    await tx.insert(campusNotices).values({ collegeId: r.collegeId, title: r.title, body: r.body })
    out.push(r)
  }
  const soon = (await tx.execute<{ college_id: string; booking_no: string; activity: ActivityKind; topic: string | null; slot: SlotTime; venue: string | null; trainer: string | null; trainer_email: string | null }>(sql`
    select b.college_id, b.booking_no, b.activity, b.topic, coalesce(b.confirmed_time, b.preferred_time) as slot, b.venue, u.name as trainer, u.email as trainer_email from campus_bookings b left join users u on u.id = b.assigned_to
    where b.status = 'confirmed' and b.confirmed_date = ${today}::date + 1`)).rows
  for (const b of soon) {
    await add({ collegeId: b.college_id, title: `Reminder: booking ${b.booking_no} is tomorrow`, body: [whatOf(b), `Time: ${SLOT_LABEL[b.slot]}`, b.venue ? `Venue: ${b.venue}` : null, b.trainer ? `From techcadd: ${b.trainer}` : null].filter(Boolean).join('\n'), trainer: b.trainer && b.trainer_email ? { name: b.trainer, email: b.trainer_email } : null })
  }
  const asked = (await tx.execute<{ college_id: string; booking_no: string; activity: ActivityKind; topic: string | null }>(sql`
    select b.college_id, b.booking_no, b.activity, b.topic from campus_bookings b
    where b.status = 'completed' and b.completed_at < now() - interval '2 days' and b.completed_at > now() - interval '14 days' and not exists (select 1 from campus_feedback f where f.booking_id = b.id)`)).rows
  for (const b of asked) await add({ collegeId: b.college_id, title: `Please share your feedback on booking ${b.booking_no}`, body: `${whatOf(b)}\nIt takes a minute, under Feedback & Suggestions.`, trainer: null })
  return out
}

/** Counts for the top of the staff page. */
export async function campusCounts(actor: Actor, on?: Tx) {
  assertCan(actor, 'read', 'campus')
  return sys(on, async (tx) => {
    const [r] = (await tx.execute<Record<string, string>>(sql`select
      (select count(*) from campus_bookings where status in ('submitted', 'under_review', 'reschedule_requested')) as bookings,
      (select count(*) from campus_contacts where status = 'pending') as accounts,
      (select count(*) from colleges where pending_changes is not null) as profiles,
      (select count(*) from campus_messages where replied_at is null) as messages`)).rows
    return { bookings: n(r.bookings), accounts: n(r.accounts), profiles: n(r.profiles), messages: n(r.messages) }
  })
}
