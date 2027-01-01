// The ONLY place registrations are written. Callers pass an open tenant transaction (withTenant).
import { z } from 'zod'
import { emitRegistration } from '@/modules/integrations/webhooks'
import { confirmRegistration } from '@/modules/notifications/whatsapp-events'
import { and, eq, ilike, or, sql } from 'drizzle-orm'
import { moveLoginEmail } from '@/modules/users/login-email'
import { alias } from 'drizzle-orm/pg-core'
import { audit } from '@/lib/audit'
import type { ListQuery } from '@/lib/list-query'
import { cleanQuery, inRange, orderFrom, escapeLike } from '@/lib/list-query-sql'
import { assertCan, can } from '@/lib/auth/permissions'
import { branches, calls, courses, departments, enquiries, enquiryEvents, lookups, personOccupations, persons, registrationEvents, registrations } from '@/lib/db/schema'
import { withSystem, type Actor, type Tx } from '@/lib/db/withTenant'
import { courseEndDate, finishDate, registrationRunDays, type CourseLength } from './course-days'
import { classWindowText } from '@/lib/class-time'
import { nextEnquiryNo, nextRegNo, peekRegNo } from '@/lib/numbering'
import { transitionEnquiry } from '../enquiries/service'
import { postCharge, writeFeePlan } from '../fees/service'
import { MIN_FIRST_PAYMENT, type FeePlan } from '../fees/plan'
import { upsertPerson } from '../people/upsert'
import { REG_TRANSITIONS } from './status'
import { aadhaarColumns, openAadhaar } from '../people/aadhaar-store'
import {
  createRegistrationInput, regDatesInput, regTransitionInput, REG_ORIGINS,
  type CreateRegistrationInput, type RegDatesInput, type RegOrigin, type RegTransitionInput,
} from './validators'

export { REG_TRANSITIONS } from './status'

const needBranch = (actor: Actor) => {
  if (!actor.branchId) throw new Error('Choose a branch first (super admin must act inside a branch)')
  return actor.branchId
}

/** Refuses a registration while the same student (mobile or e-mail) has a running course in another branch. */
async function assertNotRunningElsewhere(tx: Tx, branchId: string, personId: string, typedEmail: string | null) {
  const [me] = await tx.select({ phoneNorm: persons.phoneNorm, email: persons.email }).from(persons).where(eq(persons.id, personId))
  if (!me) return
  const email = (typedEmail?.trim() || me.email?.trim() || '').toLowerCase()
  // other branches' records are outside this branch's view: looked up on the server's own connection, read only
  const [run] = await withSystem(async (s) => (await s.execute<{ reg_no: string; status: string; course: string | null; branch: string }>(sql`
    select r.reg_no, r.status::text as status, coalesce(c.title, r.custom_course_title) as course, b.name as branch
    from registrations r join persons p on p.id = r.person_id join branches b on b.id = r.branch_id left join courses c on c.id = r.course_id
    where r.branch_id <> ${branchId}::uuid and r.deleted_at is null and p.deleted_at is null and r.status in ('active', 'on_hold')
      and (p.phone_norm = ${me.phoneNorm} ${email ? sql`or lower(p.email) = ${email}` : sql``})
    order by r.created_at desc limit 1`)).rows)
  if (run) throw new Error(`This student is still on a course at ${run.branch}: ${run.course ?? 'course'} (${run.reg_no}, ${run.status.replace('_', ' ')}). A student studies in one branch at a time: they can be registered here once that course is completed there, or ${run.branch} can move them here with Request Transfer.`)
}

/** `quiet`: imports of old data, which must not message anyone. */
const ORIGIN_TEXT: Record<RegOrigin, string> = { link: 'a registration link', call: 'a random call', lead: 'a lead', walkin: 'a walk-in' }

/**
 * The lead of a student registered directly: an enquiry with the source picked (visited only for a walk-in), and for
 * one who came by a random call that call too (already made into this enquiry). No thank-you message: they are being
 * registered now. The registration then moves the enquiry to Joined as for any lead.
 */
async function originLead(tx: Tx, actor: Actor, o: { branchId: string; branchCode: string; personId: string; departmentId: string | null; courseId: string | null; classModeId: string | null; fee: number | null; kind: RegOrigin; sourceId?: string | null; callId?: string | null; at?: Date }) {
  if (!o.departmentId) throw new Error('Department is required')
  // registered from a random call already logged: that call becomes this lead's call (not a second one)
  let fromCall: string | null = null
  if (o.callId) {
    const [k] = await tx.select({ id: calls.id, branchId: calls.branchId, enquiryId: calls.enquiryId, deletedAt: calls.deletedAt }).from(calls).where(eq(calls.id, o.callId)).for('update')
    if (!k || k.deletedAt || k.branchId !== o.branchId) throw new Error('This random call is not available')
    if (k.enquiryId) throw new Error('This random call is already an enquiry: register it from Leads')
    fromCall = k.id
    o = { ...o, kind: 'call' }
  }
  if (o.sourceId) {
    const [src] = await tx.select({ id: lookups.id }).from(lookups).where(and(eq(lookups.id, o.sourceId), eq(lookups.kind, 'enquiry_source')))
    if (!src) throw new Error('Pick an enquiry source from the list')
  }
  const enquiryNo = await nextEnquiryNo(tx, o.branchId, o.branchCode)
  const walkin = o.kind === 'walkin'
  const [enq] = await tx.insert(enquiries).values({
    enquiryNo, branchId: o.branchId, personId: o.personId, sourceId: o.sourceId ?? null, departmentId: o.departmentId, courseId: o.courseId, classModeId: o.classModeId,
    proposedFee: o.fee, assignedTo: actor.userId, createdBy: actor.userId, visited: walkin, ...(walkin ? { visitedAt: o.at ?? new Date() } : {}), ...(o.at ? { createdAt: o.at } : {}),
  }).returning({ id: enquiries.id })
  await tx.insert(enquiryEvents).values({ enquiryId: enq.id, branchId: o.branchId, byUser: actor.userId, fromStatus: null, toStatus: 'new', note: `Registered directly: came by ${ORIGIN_TEXT[o.kind]}` })
  if (fromCall) {
    await tx.update(calls).set({ enquiryId: enq.id }).where(eq(calls.id, fromCall))
    await audit(tx, actor, { action: 'update', entity: 'call', entityId: fromCall, after: { enquiryId: enq.id, byRegistration: true } })
  } else if (o.kind === 'call') {
    const [call] = await tx.insert(calls).values({ branchId: o.branchId, personId: o.personId, receivedBy: actor.userId, departmentId: o.departmentId, courseId: o.courseId, proposedFee: o.fee, enquiryId: enq.id, remarks: 'Registered directly', ...(o.at ? { calledAt: o.at } : {}) }).returning({ id: calls.id })
    await audit(tx, actor, { action: 'create', entity: 'call', entityId: call.id, after: { enquiryId: enq.id, byRegistration: true } })
  }
  await audit(tx, actor, { action: 'create', entity: 'enquiry', entityId: enq.id, after: { enquiryNo, personId: o.personId, origin: o.kind, byRegistration: true } })
  return enq.id
}

export async function createRegistration(tx: Tx, actor: Actor, raw: CreateRegistrationInput, opts: { quiet?: boolean } = {}) {
  assertCan(actor, 'create', 'registration')
  const input = createRegistrationInput.parse(raw)
  const branchId = needBranch(actor)
  const [branch] = await tx.select().from(branches).where(eq(branches.id, branchId))
  if (!branch) throw new Error('Branch not found')

  let personId: string
  let departmentId = input.departmentId ?? null
  let courseId = input.courseId ?? null
  let classModeId = input.classModeId ?? null
  let totalFee = input.totalFee ?? null
  let enquiryId: string | null = null
  let creditTo: string | null = null // the one who requested this registration (Team Progress counts it for them)

  if (input.enquiryId) {
    // Convert an enquiry: everything already captured is reused, nothing is retyped (P2).
    const [enq] = await tx.select().from(enquiries).where(eq(enquiries.id, input.enquiryId)).for('update')
    if (!enq) throw new Error('Enquiry not found')
    if (enq.status === 'dead') throw new Error('This enquiry is marked dead - revive it before registering')
    const [already] = await tx.select({ id: registrations.id }).from(registrations).where(eq(registrations.enquiryId, enq.id))
    if (already) throw new Error('This enquiry already has a registration')
    enquiryId = enq.id
    creditTo = enq.regRequestBy ?? null
    personId = enq.personId
    departmentId ??= enq.departmentId
    courseId ??= enq.courseId
    classModeId ??= enq.classModeId
    totalFee ??= enq.actualFee ?? enq.proposedFee
  } else {
    personId = (await upsertPerson(tx, branchId, input.person!)).person.id
    // a direct registration that says how the student came: their lead (and random call) is made now, joined below
    if (input.origin && input.kind === 'new') enquiryId = await originLead(tx, actor, { branchId, branchCode: branch.code, personId, departmentId, courseId, classModeId, fee: totalFee, ...input.origin })
  }

  // One branch at a time: a student who finished their course in another branch can be registered here (their details
  // copied in with "Use these details"), but not while a course of theirs is still running (active / on hold) there.
  // The same student = the same mobile number or e-mail. To move a running course here: Request Transfer.
  if (!opts.quiet) await assertNotRunningElsewhere(tx, branchId, personId, input.profile?.email ?? null)

  const custom = input.customCourse ?? null
  if (custom) courseId = null // a customized course replaces the one from the list (also the enquiry's)
  // the same student is not admitted twice to a course they are still on (a new course for them is an upgrade)
  if (courseId && !opts.quiet) {
    const [twice] = (await tx.execute<{ reg_no: string; status: string }>(sql`
      select reg_no, status::text as status from registrations
      where person_id = ${personId}::uuid and course_id = ${courseId}::uuid and status in ('active', 'on_hold') and deleted_at is null limit 1`)).rows
    if (twice) throw new Error(`This student is already registered for this course (${twice.reg_no}, ${twice.status.replace('_', ' ')}). Open that registration instead; for another course choose Registration type "Upgrade".`)
  }
  if (!departmentId) throw new Error('Department is required')
  if (!totalFee || totalFee <= 0) throw new Error('Total fee is required')
  // the offer fee (below the full fee) is up to whoever admits the student: no fixed discount limit

  if (input.kind === 'upgrade') {
    if (!input.previousRegistrationId) throw new Error('An upgrade must point to the previous registration')
    const [prev] = await tx.select().from(registrations).where(eq(registrations.id, input.previousRegistrationId))
    if (!prev || prev.personId !== personId) throw new Error('Previous registration must belong to the same student')
  }

  // Personal details belong to the person - update them there, once (P2).
  const prof = input.profile
  // One e-mail, one student in a branch: it is their portal login and where their receipts and certificate go.
  // (Imports of old data keep what was there.)
  if (prof?.email?.trim() && !opts.quiet) {
    const taken = (await tx.execute<{ name: string; reg_no: string | null }>(sql`
      select trim(p.first_name || ' ' || coalesce(p.last_name, '')) as name,
        (select r.reg_no from registrations r where r.person_id = p.id and r.deleted_at is null order by r.created_at desc limit 1) as reg_no
      from persons p where p.branch_id = ${branchId}::uuid and p.id <> ${personId}::uuid and p.deleted_at is null and lower(p.email) = ${prof.email.trim().toLowerCase()}
      limit 1`)).rows[0]
    if (taken) throw new Error(`This e-mail is already used by ${taken.name}${taken.reg_no ? ` (registration ${taken.reg_no})` : ''}. Use that student, or enter a different e-mail.`)
  }
  if (prof) {
    const patch = Object.fromEntries(
      Object.entries({ fatherName: prof.fatherName, motherName: prof.motherName, gender: prof.gender, dob: prof.dob, altPhone: prof.altPhone, guardianPhone: prof.guardianPhone, email: prof.email, address: prof.address, ...(prof.aadhaarNo ? aadhaarColumns(prof.aadhaarNo) : {}) })
        .filter(([, v]) => v != null && v !== ''),
    )
    if (Object.keys(patch).length) await tx.update(persons).set(patch).where(eq(persons.id, personId))
    if (patch.email) await moveLoginEmail(tx, actor, personId, String(patch.email)) // a student from before with a portal login
  }
  if (input.occupation) await tx.insert(personOccupations).values({ personId, branchId, ...input.occupation })

  const regNo = await nextRegNo(tx, branchId, branch.code)
  const [reg] = await tx
    .insert(registrations)
    .values({
      regNo, branchId, personId, enquiryId, creditTo, kind: input.kind, previousRegistrationId: input.previousRegistrationId ?? null,
      departmentId, courseId, classModeId,
      customCourseTitle: custom?.title ?? null,
      customCourse: custom ? { durationWeeks: custom.durationWeeks ?? null, feeMode: custom.feeMode, modules: custom.modules.map((m) => ({ name: m.name, fee: m.fee ?? null })) } : null,
      enrollmentDate: input.enrollmentDate, joiningDate: input.joiningDate ?? null,
      classMinutesPerDay: input.classMinutesPerDay ?? null, classDaysPerWeek: input.classDaysPerWeek ?? null, classStartTime: input.classStartTime ?? null,
      courseHours: input.courseHours ?? null, expectedEndDate: input.expectedEndDate ?? null, totalFee, listFee: input.listFee ?? null, courseFee: input.courseFee ?? null, gstAmount: input.gstAmount ?? null, projectCertificate: input.projectCertificate ?? false,
      internshipOffer: input.internshipOffer ?? false, internshipCompletion: input.internshipCompletion ?? false,
      offerTemplateId: input.internshipOffer ? input.offerTemplateId ?? null : null, completionTemplateId: input.internshipCompletion ? input.completionTemplateId ?? null : null,
      letterCompanyId: input.internshipOffer || input.internshipCompletion ? input.letterCompanyId ?? null : null,
      createdBy: actor.userId,
    })
    .returning()
  await postCharge(tx, actor, { id: reg.id, branchId, totalFee })
  if (input.feePlan) await writeFeePlan(tx, { id: reg.id, branchId }, totalFee, input.feePlan)
  await tx.insert(registrationEvents).values({ registrationId: reg.id, branchId, byUser: actor.userId, fromStatus: null, toStatus: 'active', note: enquiryId ? 'Converted from enquiry' : 'Direct registration' })

  if (enquiryId) {
    await tx.update(enquiries).set({ actualFee: totalFee }).where(eq(enquiries.id, enquiryId))
    const [enq] = await tx.select({ status: enquiries.status }).from(enquiries).where(eq(enquiries.id, enquiryId))
    if (enq.status !== 'joined') await transitionEnquiry(tx, actor, { enquiryId, to: 'joined', note: `Registered as ${regNo}` }, { byRegistration: true })
  }
  await audit(tx, actor, { action: 'create', entity: 'registration', entityId: reg.id, after: { regNo, personId, totalFee, projectCertificate: input.projectCertificate ?? false } })
  await emitRegistration(tx, reg.id)
  if (!opts.quiet) await confirmRegistration(tx, reg.id)
  return reg
}

/** The registration number the next registration of the actor's branch will get (shown on the form; it is minted on save). */
export async function upcomingRegNo(tx: Tx, actor: Actor): Promise<string | null> {
  assertCan(actor, 'create', 'registration')
  if (!actor.branchId) return null
  const [branch] = await tx.select({ code: branches.code }).from(branches).where(eq(branches.id, actor.branchId))
  return branch ? peekRegNo(tx, actor.branchId, branch.code) : null
}

export async function transitionRegistration(tx: Tx, actor: Actor, raw: RegTransitionInput) {
  assertCan(actor, 'status', 'registration')
  const input = regTransitionInput.parse(raw)
  const [reg] = await tx.select().from(registrations).where(eq(registrations.id, input.registrationId)).for('update')
  if (!reg) throw new Error('Registration not found')
  if (!REG_TRANSITIONS[reg.status].includes(input.to)) throw new Error(`Illegal status change: ${reg.status} -> ${input.to}`)
  if ((input.to === 'discontinued' || input.to === 'on_hold') && !input.note?.trim()) throw new Error('A reason is required')
  if (reg.status === 'completed' && !input.note?.trim()) throw new Error('A reason is required')
  if (reg.status === 'discontinued' || reg.status === 'completed') assertCan(actor, 'approve', 'registration') // reactivation / a completed course changed

  await tx.insert(registrationEvents).values({ registrationId: reg.id, branchId: reg.branchId, byUser: actor.userId, fromStatus: reg.status, toStatus: input.to, note: input.note })
  const [updated] = await tx.update(registrations).set({ status: input.to, updatedAt: new Date() }).where(eq(registrations.id, reg.id)).returning()
  await audit(tx, actor, { action: 'transition', entity: 'registration', entityId: reg.id, before: { status: reg.status }, after: { status: input.to } })
  return updated
}

/**
 * Filters (query.f): status, kind (new|upgrade), dept, course, mode. Date range = enrolment date.
 * Sort: created, enrolled, reg, name, fee, status.
 */
export async function listRegistrations(
  tx: Tx,
  actor: Actor,
  opts: { q?: string; status?: (typeof registrations.$inferSelect)['status']; limit?: number; offset?: number; query?: ListQuery } = {},
) {
  assertCan(actor, 'read', 'registration')
  const mode = alias(lookups, 'mode')
  const c = cleanQuery({ ...opts.query, q: opts.query?.q ?? opts.q })
  const status = opts.status ?? c.one(['active', 'on_hold', 'discontinued', 'completed', 'transferred'] as const, 'status')
  const kind = c.one(['new', 'upgrade'] as const, 'kind')
  const name = sql<string>`trim(${persons.firstName} || ' ' || coalesce(${persons.lastName}, ''))`
  const where = and(
    // the branch's own students only: a student shared INTO this branch for some classes is not one of its registrations
    sql`(app_branch() is null or ${registrations.branchId} = app_branch())`,
    status ? eq(registrations.status, status) : undefined,
    kind ? eq(registrations.kind, kind) : undefined,
    c.id('dept') ? eq(registrations.departmentId, c.id('dept')!) : undefined,
    c.id('course') ? eq(registrations.courseId, c.id('course')!) : undefined,
    c.id('mode') ? eq(registrations.classModeId, c.id('mode')!) : undefined,
    inRange(registrations.enrollmentDate, c.from, c.to),
    c.like ? or(ilike(persons.firstName, c.like), ilike(persons.lastName, c.like), ilike(persons.phone, c.like), sql`${name} ilike ${c.like}`, ilike(registrations.regNo, c.like), ilike(registrations.legacyRegNo, c.like)) : undefined,
  )
  const rows = await tx
    .select({
      id: registrations.id, branchId: registrations.branchId, enquiryId: registrations.enquiryId, regNo: registrations.regNo, status: registrations.status, kind: registrations.kind,
      enrollmentDate: registrations.enrollmentDate, totalFee: registrations.totalFee,
      joiningDate: sql<string | null>`${registrations.joiningDate}::text`, expectedEndDate: sql<string | null>`${registrations.expectedEndDate}::text`,
      // the course's length (Edit dates works the finish date out from it)
      courseHours: registrations.courseHours, classMinutesPerDay: registrations.classMinutesPerDay, classDaysPerWeek: registrations.classDaysPerWeek,
      courseDurationValue: courses.durationValue, courseDurationUnit: courses.durationUnit,
      // Paid so far (anything that brought the balance down other than a discount). Below the minimum the student is not active yet.
      settled: sql<number>`coalesce((select b.charged - b.discounted - b.balance from v_fee_balance b where b.registration_id = ${registrations.id}), 0)::int`,
      feeRequest: sql<boolean>`exists (select 1 from fee_change_requests q where q.registration_id = ${registrations.id} and q.status = 'pending')`,
      // on hold / discontinued: the reason given with that change
      statusNote: sql<string | null>`case when ${registrations.status} in ('on_hold', 'discontinued') then (select e2.note from registration_events e2 where e2.registration_id = ${registrations.id} and e2.to_status = ${registrations.status} and e2.from_status is distinct from e2.to_status order by e2.at desc limit 1) end`,
      name,
      phone: persons.phone, department: departments.name, course: sql<string | null>`coalesce(${courses.title}, ${registrations.customCourseTitle})`, mode: mode.value,
    })
    .from(registrations)
    .innerJoin(persons, eq(persons.id, registrations.personId))
    .innerJoin(departments, eq(departments.id, registrations.departmentId))
    .leftJoin(courses, eq(courses.id, registrations.courseId))
    .leftJoin(mode, eq(mode.id, registrations.classModeId))
    .where(where)
    .orderBy(orderFrom(
      { created: registrations.createdAt, enrolled: registrations.enrollmentDate, reg: registrations.regNo, name: sql`lower(${name})`, fee: registrations.totalFee, status: registrations.status },
      c.sort, c.dir, 'created', registrations.id,
    ))
    .limit(opts.limit ?? 25)
    .offset(opts.offset ?? 0)
  // the same count also recounts the page's cards for this search and these filters
  const [{ n, active, onHold }] = await tx.select({
    n: sql<number>`count(*)::int`,
    active: sql<number>`(count(*) filter (where ${registrations.status} = 'active'))::int`,
    onHold: sql<number>`(count(*) filter (where ${registrations.status} = 'on_hold'))::int`,
  }).from(registrations).innerJoin(persons, eq(persons.id, registrations.personId)).where(where)
  // fees only with "See their fees" (seeing students is not seeing their money); whether the first payment is in still shows
  const money = can(actor, 'money', 'registration')
  return {
    rows: rows.map((r) => (money ? r : { ...r, totalFee: null, settled: r.settled >= MIN_FIRST_PAYMENT ? MIN_FIRST_PAYMENT : 0, feeRequest: false })), total: n,
    /** the cards of Summaries['registrations'] that count this list ("Enquiries to convert" does not) */
    summary: { total: n, active: Number(active), onHold: Number(onHold) },
  }
}

export async function registrationHistory(tx: Tx, actor: Actor, registrationId: string) {
  assertCan(actor, 'read', 'registration')
  return tx.select().from(registrationEvents).where(eq(registrationEvents.registrationId, registrationId)).orderBy(registrationEvents.at)
}

/** Active registrations matching a search, for pickers (e.g. "add a student to a batch"). Max 20. */
export async function searchActiveRegistrations(tx: Tx, actor: Actor, q: string) {
  assertCan(actor, 'read', 'registration')
  const like = `%${escapeLike(q.trim())}%`
  const res = await tx.execute<{ id: string; reg_no: string; name: string; mode: string | null; start: string | null; minutes: number | null }>(sql`
    select r.id, r.reg_no, trim(p.first_name || ' ' || coalesce(p.last_name, '')) as name, l.value as mode, r.class_start_time as start, r.class_minutes_per_day as minutes
    from registrations r join persons p on p.id = r.person_id left join lookups l on l.id = r.class_mode_id
    -- the branch's own students; whoever runs online batches also finds the online students of every branch
    where r.status = 'active' and (app_branch() is null or r.branch_id = app_branch() or (app_batch_online() and r.id in (select app_online_students()))) and (${q.trim() === ''} or p.first_name ilike ${like} or p.last_name ilike ${like} or p.phone ilike ${like} or r.reg_no ilike ${like} or r.legacy_reg_no ilike ${like})
    order by r.created_at desc limit 20`)
  return res.rows.map((r) => ({ id: r.id, label: [`${r.reg_no} · ${r.name}`, r.mode, r.start ? classWindowText(r.start, r.minutes) : null].filter(Boolean).join(' · ') }))
}

export type EnquiryForRegistration = {
  id: string; enquiryNo: string; status: string; visited: boolean; visitedAt: string | null; createdAt: string
  firstName: string; lastName: string | null; phone: string; altPhone: string | null; email: string | null; dob: string | null; gender: string | null; address: string | null
  fatherName: string | null; motherName: string | null; guardianPhone: string | null
  aadhaarNo: string | null; occupationTypeId: string | null; qualification: string | null; schoolOrCollege: string | null
  departmentId: string | null; department: string | null; courseId: string | null; course: string | null; classModeId: string | null; classMode: string | null
  courseFee: number | null; proposedFee: number | null; source: string | null; category: string | null; assignedTo: string | null; callRemark: string | null
}

/** Everything known about a lead or enquiry that can still be registered: shown on the registration page and used to fill it. */
export async function enquiryForRegistration(tx: Tx, actor: Actor, rawId: string): Promise<EnquiryForRegistration | null> {
  assertCan(actor, 'create', 'registration')
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawId)) return null
  const res = await tx.execute<Record<string, never>>(sql`
    select e.id, e.enquiry_no, e.status::text as status, e.visited, e.visited_at, e.created_at, e.department_id, e.course_id, e.class_mode_id, e.course_fee, e.proposed_fee, e.call_remark,
      p.first_name, p.last_name, p.phone, p.alt_phone, p.email, p.dob::text as dob, p.gender, p.address, p.father_name, p.mother_name, p.guardian_phone, p.aadhaar_no,
      occ.type_id as occupation_type_id, occ.qualification, occ.school_or_college,
      d.name as department, c.title as course, md.value as class_mode, src.value as source, lc.name as category, u.name as assigned_to,
      exists (select 1 from registrations r where r.enquiry_id = e.id) as registered
    from enquiries e join persons p on p.id = e.person_id left join departments d on d.id = e.department_id left join courses c on c.id = e.course_id
      left join lookups md on md.id = e.class_mode_id left join lookups src on src.id = e.source_id left join lead_categories lc on lc.id = e.category_id left join users u on u.id = e.assigned_to
      left join lateral (select o.type_id, o.qualification, o.school_or_college from person_occupations o where o.person_id = p.id order by o.valid_from desc limit 1) occ on true
    where e.id = ${rawId}`)
  const r = res.rows[0] as Record<string, never> | undefined
  if (!r || r.registered || r.status === 'dead') return null
  if (!can(actor, 'pii', 'registration')) (r as Record<string, unknown>).aadhaar_no = null
  const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null)
  return {
    id: r.id, enquiryNo: r.enquiry_no, status: r.status, visited: r.visited, visitedAt: iso(r.visited_at), createdAt: iso(r.created_at)!,
    firstName: r.first_name, lastName: r.last_name, phone: r.phone, altPhone: r.alt_phone, email: r.email, dob: r.dob, gender: r.gender, address: r.address,
    fatherName: r.father_name, motherName: r.mother_name, guardianPhone: r.guardian_phone,
    aadhaarNo: openAadhaar(r.aadhaar_no), occupationTypeId: r.occupation_type_id, qualification: r.qualification, schoolOrCollege: r.school_or_college,
    departmentId: r.department_id, department: r.department, courseId: r.course_id, course: r.course, classModeId: r.class_mode_id, classMode: r.class_mode,
    courseFee: r.course_fee, proposedFee: r.proposed_fee, source: r.source, category: r.category, assignedTo: r.assigned_to, callRemark: r.call_remark,
  }
}

// ---- Where a registration can start from: a random call, a lead, a visited enquiry, or (an upgrade) an older registration ----

/** The student's details that fill the registration form, whatever they were fetched from. */
export type StudentPrefill = Pick<EnquiryForRegistration,
  'firstName' | 'lastName' | 'phone' | 'altPhone' | 'email' | 'dob' | 'gender' | 'address' | 'fatherName' | 'motherName' | 'guardianPhone' | 'aadhaarNo' |
  'occupationTypeId' | 'qualification' | 'schoolOrCollege' | 'departmentId' | 'courseId' | 'classModeId' | 'courseFee' | 'proposedFee'>

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const PERSON_COLS = sql`p.first_name, p.last_name, p.phone, p.alt_phone, p.email, p.dob::text as dob, p.gender, p.address, p.father_name, p.mother_name, p.guardian_phone, p.aadhaar_no,
  occ.type_id as occupation_type_id, occ.qualification, occ.school_or_college`
const LATEST_OCC = sql`left join lateral (select o.type_id, o.qualification, o.school_or_college from person_occupations o where o.person_id = p.id order by o.valid_from desc limit 1) occ on true`
const personOf = (r: Record<string, never>) => ({
  firstName: r.first_name, lastName: r.last_name, phone: r.phone, altPhone: r.alt_phone, email: r.email, dob: r.dob, gender: r.gender, address: r.address,
  fatherName: r.father_name, motherName: r.mother_name, guardianPhone: r.guardian_phone, aadhaarNo: openAadhaar(r.aadhaar_no),
  occupationTypeId: r.occupation_type_id, qualification: r.qualification, schoolOrCollege: r.school_or_college,
}) as Pick<StudentPrefill, 'firstName' | 'lastName' | 'phone' | 'altPhone' | 'email' | 'dob' | 'gender' | 'address' | 'fatherName' | 'motherName' | 'guardianPhone' | 'aadhaarNo' | 'occupationTypeId' | 'qualification' | 'schoolOrCollege'>

export type SourceFilter = 'all' | 'call' | 'lead' | 'visited'
/** kind: a random call (not yet an enquiry), a lead (enquiry, not visited), a visited enquiry, or a registration (for upgrades). */
export type SourceHit = { id: string; kind: 'call' | 'lead' | 'visited' | 'registration'; ref: string; name: string; phone: string; fee: number | null }

/** Students a new registration can start from, by name, phone or enquiry no. Max 20, newest first. */
export async function searchRegistrationSources(tx: Tx, actor: Actor, q: string, filter: SourceFilter = 'all'): Promise<SourceHit[]> {
  assertCan(actor, 'create', 'registration')
  const term = q.trim()
  if (!term) return []
  const like = `%${escapeLike(term)}%`
  const name = sql`trim(p.first_name || ' ' || coalesce(p.last_name, ''))`
  const hits: (SourceHit & { at: string })[] = []
  if (filter !== 'call' && can(actor, 'read', 'enquiry')) {
    const res = await tx.execute<Record<string, never>>(sql`
      select e.id, e.enquiry_no, e.visited, ${name} as name, p.phone, coalesce(e.actual_fee, e.proposed_fee, e.course_fee) as fee, e.created_at
      from enquiries e join persons p on p.id = e.person_id
      where e.status <> 'dead' and not exists (select 1 from registrations r where r.enquiry_id = e.id)
        and (${filter === 'all'} or e.visited = ${filter === 'visited'})
        and (p.first_name ilike ${like} or p.last_name ilike ${like} or ${name} ilike ${like} or p.phone ilike ${like} or e.enquiry_no ilike ${like})
      order by e.created_at desc limit 20`)
    for (const r of res.rows) hits.push({ id: r.id, kind: r.visited ? 'visited' : 'lead', ref: r.enquiry_no, name: r.name, phone: r.phone, fee: r.fee, at: new Date(r.created_at).toISOString() })
  }
  if ((filter === 'all' || filter === 'call') && can(actor, 'read', 'call')) {
    // Random calls that have not been made into an enquiry yet.
    const res = await tx.execute<Record<string, never>>(sql`
      select k.id, ${name} as name, p.phone, k.proposed_fee as fee, k.called_at
      from calls k join persons p on p.id = k.person_id
      where k.enquiry_id is null and k.deleted_at is null
        and (p.first_name ilike ${like} or p.last_name ilike ${like} or ${name} ilike ${like} or p.phone ilike ${like})
      order by k.called_at desc limit 20`)
    for (const r of res.rows) hits.push({ id: r.id, kind: 'call', ref: 'Random call', name: r.name, phone: r.phone, fee: r.fee, at: new Date(r.called_at).toISOString() })
  }
  return hits.sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 20).map(({ at: _at, ...h }) => h)
}

export type CallForRegistration = StudentPrefill & { id: string; calledAt: string; department: string | null; course: string | null; status: string | null; callRemark: string | null; receivedBy: string | null }

/** A random call's student and what they asked about, to start a (direct) registration from. */
export async function callForRegistration(tx: Tx, actor: Actor, rawId: string): Promise<CallForRegistration | null> {
  assertCan(actor, 'create', 'registration')
  assertCan(actor, 'read', 'call')
  if (!UUID.test(rawId)) return null
  const res = await tx.execute<Record<string, never>>(sql`
    select k.id, k.called_at, k.department_id, k.course_id, k.proposed_fee, k.status, k.call_remark, ${PERSON_COLS},
      d.name as department, c.title as course, c.base_fee, u.name as received_by
    from calls k join persons p on p.id = k.person_id left join departments d on d.id = k.department_id left join courses c on c.id = k.course_id
      left join users u on u.id = k.received_by ${LATEST_OCC}
    where k.id = ${rawId} and k.enquiry_id is null and k.deleted_at is null`)
  const r = res.rows[0]
  if (!r) return null
  return {
    ...personOf(r), id: r.id, calledAt: new Date(r.called_at).toISOString(), departmentId: r.department_id, courseId: r.course_id, classModeId: null,
    courseFee: r.base_fee || null, proposedFee: r.proposed_fee, department: r.department, course: r.course, status: r.status, callRemark: r.call_remark, receivedBy: r.received_by,
  }
}

/** Registrations of any status, for "upgrading from". Max 20. */
export async function searchRegistrationsToUpgrade(tx: Tx, actor: Actor, q: string): Promise<SourceHit[]> {
  assertCan(actor, 'create', 'registration')
  const term = q.trim()
  if (!term) return []
  const like = `%${escapeLike(term)}%`
  const res = await tx.execute<Record<string, never>>(sql`
    select r.id, r.reg_no, trim(p.first_name || ' ' || coalesce(p.last_name, '')) as name, p.phone, r.total_fee
    from registrations r join persons p on p.id = r.person_id
    where p.first_name ilike ${like} or p.last_name ilike ${like} or trim(p.first_name || ' ' || coalesce(p.last_name, '')) ilike ${like}
      or p.phone ilike ${like} or r.reg_no ilike ${like} or r.legacy_reg_no ilike ${like}
    order by r.created_at desc limit 20`)
  const money = can(actor, 'money', 'registration')
  return res.rows.map((r) => ({ id: r.id, kind: 'registration' as const, ref: r.reg_no, name: r.name, phone: r.phone, fee: money ? r.total_fee : null }))
}

export type RegistrationForUpgrade = StudentPrefill & {
  id: string; regNo: string; status: string; kind: string; department: string | null; course: string | null; classMode: string | null
  enrollmentDate: string; joiningDate: string | null; expectedEndDate: string | null; totalFee: number | null; paid: number | null; balance: number | null
}

/** The older registration an upgrade continues from: the student (same person) and everything about that registration. */
export async function registrationForUpgrade(tx: Tx, actor: Actor, rawId: string): Promise<RegistrationForUpgrade | null> {
  assertCan(actor, 'create', 'registration')
  if (!UUID.test(rawId)) return null
  const res = await tx.execute<Record<string, never>>(sql`
    select r.id, r.reg_no, r.status::text as status, r.kind::text as kind, r.department_id, r.class_mode_id, r.enrollment_date::text as enrollment_date,
      r.joining_date::text as joining_date, r.expected_end_date::text as expected_end_date, r.total_fee, ${PERSON_COLS},
      d.name as department, coalesce(c.title, r.custom_course_title) as course, md.value as class_mode,
      coalesce(b.paid, 0)::int as paid, coalesce(b.balance, 0)::int as balance
    from registrations r join persons p on p.id = r.person_id left join departments d on d.id = r.department_id left join courses c on c.id = r.course_id
      left join lookups md on md.id = r.class_mode_id left join v_fee_balance b on b.registration_id = r.id ${LATEST_OCC}
    where r.id = ${rawId}`)
  const r = res.rows[0]
  if (!r) return null
  const money = can(actor, 'money', 'registration')
  const person = personOf(r)
  return {
    ...person, aadhaarNo: can(actor, 'pii', 'registration') ? person.aadhaarNo : null,
    id: r.id, regNo: r.reg_no, status: r.status, kind: r.kind, departmentId: r.department_id, courseId: null, classModeId: r.class_mode_id,
    courseFee: null, proposedFee: null, department: r.department, course: r.course, classMode: r.class_mode,
    enrollmentDate: r.enrollment_date, joiningDate: r.joining_date, expectedEndDate: r.expected_end_date,
    totalFee: money ? r.total_fee : null, paid: money ? r.paid : null, balance: money ? r.balance : null,
  }
}

/** The course's length as head office set it ("1 month", "120 hours"); null without a course or a length. */
export async function courseLengthOf(tx: Tx, courseId: string | null): Promise<CourseLength | null> {
  if (!courseId) return null
  const [c] = await tx.select({ value: courses.durationValue, unit: courses.durationUnit }).from(courses).where(eq(courses.id, courseId))
  return c?.value && c.unit ? c : null
}

/** Corrects the dates of a registration afterwards (back-dating), with the reason kept in the history and the audit log. */
export async function updateRegistrationDates(tx: Tx, actor: Actor, raw: RegDatesInput) {
  assertCan(actor, 'backdate', 'registration')
  const input = regDatesInput.parse(raw)
  const [reg] = await tx.select().from(registrations).where(eq(registrations.id, input.registrationId)).for('update')
  if (!reg) throw new Error('Registration not found')
  const before = { enrollmentDate: String(reg.enrollmentDate), joiningDate: reg.joiningDate ? String(reg.joiningDate) : null, expectedEndDate: reg.expectedEndDate ? String(reg.expectedEndDate) : null }
  // The finish date is not typed: it is the joining date plus the course's length, off the weekend. The length is the
  // course's hours at the class time, or (an old registration without them) the days it had between joining and finish.
  // A course set in months ends on the same day of the month, that many months on (at the student's class time).
  const runDays = registrationRunDays({ ...reg, joiningDate: before.joiningDate, expectedEndDate: before.expectedEndDate })
  const start = input.joiningDate ?? input.enrollmentDate
  const len = await courseLengthOf(tx, reg.courseId)
  const byMonths = len?.unit === 'months' ? courseEndDate(start, len, reg.courseHours, reg.classMinutesPerDay, reg.classDaysPerWeek) : ''
  const after = { enrollmentDate: input.enrollmentDate, joiningDate: input.joiningDate ?? null, expectedEndDate: byMonths || (runDays ? finishDate(start, runDays) : input.expectedEndDate ?? null) }
  if (JSON.stringify(before) === JSON.stringify(after)) throw new Error('No date was changed')
  await tx.update(registrations).set({ ...after, updatedAt: new Date() }).where(eq(registrations.id, reg.id))
  await tx.insert(registrationEvents).values({ registrationId: reg.id, branchId: reg.branchId, byUser: actor.userId, fromStatus: reg.status, toStatus: reg.status, note: `Dates changed: ${input.note}` })
  await audit(tx, actor, { action: 'update', entity: 'registration_dates', entityId: reg.id, before, after: { ...after, note: input.note } })
  return after
}

export type RegistrationDetails = {
  id: string; regNo: string; status: string; kind: string; active: boolean; personId: string
  branch: string; branchCity: string | null
  name: string; firstName: string; lastName: string | null; phone: string; altPhone: string | null; guardianPhone: string | null; email: string | null
  fatherName: string | null; motherName: string | null; dob: string | null; gender: string | null; address: string | null; aadhaarNo: string | null
  occupation: string | null; qualification: string | null; schoolOrCollege: string | null
  department: string | null; course: string | null; customModules: string[]; classMode: string | null
  enrollmentDate: string; joiningDate: string | null; expectedEndDate: string | null
  classMinutesPerDay: number | null; classDaysPerWeek: number | null; classStartTime: string | null; courseHours: number | null
  /** fees: only with "See their fees" (otherwise null, and no installments) */
  listFee: number | null; courseFee: number | null; gstAmount: number | null; totalFee: number | null; paid: number | null; balance: number | null
  feePlan: FeePlan | null; installments: { dueDate: string; amount: number; status: string }[]
  /** what the person looking may see (personal details are null without "See personal details") */
  sees: { pii: boolean; money: boolean }
  enquiryNo: string | null; upgradedFrom: string | null; photoId: string | null; createdBy: string | null; createdAt: string
  // certificates and internship letters
  projectCertificate: boolean
  letters: RegistrationLettersView
  /** every status change (on hold, discontinued, back to active, completed…) with its reason and who made it, newest first */
  statusHistory: { at: string; from: string | null; to: string; note: string | null; by: string | null }[]
}

/** Everything about one registration and its student: the details view of the registrations table and the ID card. */
export async function registrationDetails(tx: Tx, actor: Actor, rawId: string): Promise<RegistrationDetails | null> {
  assertCan(actor, 'read', 'registration')
  if (!UUID.test(rawId)) return null
  const res = await tx.execute<Record<string, never>>(sql`
    select r.id, r.reg_no, r.status::text as status, r.kind::text as kind, r.enrollment_date::text as enrollment_date, r.joining_date::text as joining_date,
      r.expected_end_date::text as expected_end_date, r.class_minutes_per_day, r.class_days_per_week, r.class_start_time, r.course_hours,
      r.list_fee, r.course_fee, r.gst_amount, r.total_fee, r.fee_plan, r.custom_course, r.project_certificate, r.created_at, ${PERSON_COLS},
      br.name as branch, br.city as branch_city, d.name as department, coalesce(c.title, r.custom_course_title) as course, md.value as class_mode, ot.value as occupation,
      coalesce(b.paid, 0)::int as paid, coalesce(b.balance, 0)::int as balance, r.person_id,
      e.enquiry_no, pr.reg_no as upgraded_from, u.name as created_by,
      (select dc.id from registration_documents dc where dc.registration_id = r.id and dc.kind = 'photo' order by dc.uploaded_at desc limit 1) as photo_id
    from registrations r join persons p on p.id = r.person_id join branches br on br.id = r.branch_id
      left join departments d on d.id = r.department_id left join courses c on c.id = r.course_id left join lookups md on md.id = r.class_mode_id
      left join v_fee_balance b on b.registration_id = r.id left join enquiries e on e.id = r.enquiry_id
      left join registrations pr on pr.id = r.previous_registration_id left join users u on u.id = r.created_by
      ${LATEST_OCC} left join lookups ot on ot.id = occ.type_id
    where r.id = ${rawId}`)
  const r = res.rows[0]
  if (!r) return null
  const inst = await tx.execute<{ due_date: string; amount: number; status: string }>(sql`
    select due_date::text as due_date, amount, status::text as status from installments where registration_id = ${rawId} and status <> 'cancelled' order by due_date, created_at`)
  const custom = r.custom_course as { modules?: { name: string }[] } | null
  // personal details only with "See personal details", fees only with "See their fees", letters and the certificate with their own areas
  const pii = can(actor, 'pii', 'registration'), money = can(actor, 'money', 'registration')
  const person = personOf(r)
  const hidden = pii ? {} : { aadhaarNo: null, altPhone: null, guardianPhone: null, fatherName: null, motherName: null, address: null }
  const letters = await lettersView(tx, rawId)
  const hist = (await tx.execute<{ at: string; from_status: string | null; to_status: string; note: string | null; by: string | null }>(sql`
    select e.at::text, e.from_status::text, e.to_status::text, e.note, u.name as by from registration_events e left join users u on u.id = e.by_user
    where e.registration_id = ${rawId} order by e.at desc limit 50`)).rows
  return {
    ...person, ...hidden, sees: { pii, money }, id: r.id, personId: r.person_id, regNo: r.reg_no, status: r.status, kind: r.kind, active: (r.paid as number) >= MIN_FIRST_PAYMENT,
    branch: r.branch, branchCity: r.branch_city, name: [r.first_name, r.last_name].filter(Boolean).join(' '),
    occupation: r.occupation, department: r.department, course: r.course, customModules: custom?.modules?.map((m) => m.name) ?? [], classMode: r.class_mode,
    enrollmentDate: r.enrollment_date, joiningDate: r.joining_date, expectedEndDate: r.expected_end_date,
    classMinutesPerDay: r.class_minutes_per_day, classDaysPerWeek: r.class_days_per_week, classStartTime: r.class_start_time, courseHours: r.course_hours,
    listFee: money ? r.list_fee : null, courseFee: money ? r.course_fee : null, gstAmount: money ? r.gst_amount : null, totalFee: money ? r.total_fee : null, paid: money ? r.paid : null, balance: money ? r.balance : null,
    feePlan: money ? r.fee_plan : null, installments: money ? inst.rows.map((i) => ({ dueDate: i.due_date, amount: i.amount, status: i.status })) : [],
    enquiryNo: r.enquiry_no, upgradedFrom: r.upgraded_from, photoId: r.photo_id, createdBy: r.created_by, createdAt: new Date(r.created_at).toISOString(),
    projectCertificate: !!r.project_certificate,
    statusHistory: hist.map((h) => ({ at: new Date(h.at).toISOString(), from: h.from_status, to: h.to_status, note: h.note, by: h.by })),
    letters: { ...letters, intern: can(actor, 'read', 'internship') ? letters.intern : null, certificate: can(actor, 'read', 'certificate') ? letters.certificate : null },
  }
}

/** The registration's internship letters and certificate, for the View window. */
export type RegistrationLettersView = {
  offer: boolean; completion: boolean; offerTemplate: string; completionTemplate: string
  intern: { id: string; refNo: string; status: string; designation: string; offerIssuedAt: string | null; completedAt: string | null; wantsOffer: boolean } | null
  certificate: { certNo: string; hash: string; issuedAt: string; revoked: boolean } | null
}
async function lettersView(tx: Tx, id: string): Promise<RegistrationLettersView> {
  const [r] = (await tx.execute<Record<string, unknown>>(sql`
    select r.internship_offer, r.internship_completion, ot.name as offer_tpl, ct.name as completion_tpl
    from registrations r left join letter_templates ot on ot.id = r.offer_template_id left join letter_templates ct on ct.id = r.completion_template_id where r.id = ${id}`)).rows
  const [i] = (await tx.execute<Record<string, unknown>>(sql`
    select id, ref_no, status, designation, offer_issued_at, completed_at, wants_offer from internships where registration_id = ${id} and status <> 'cancelled' order by created_at desc limit 1`)).rows
  const [c] = (await tx.execute<Record<string, unknown>>(sql`select cert_no, verification_hash, issued_at, is_revoked from certificates where registration_id = ${id} order by is_revoked, issued_at desc limit 1`)).rows
  const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null)
  return {
    offer: !!r?.internship_offer, completion: !!r?.internship_completion, offerTemplate: (r?.offer_tpl as string) ?? 'Standard', completionTemplate: (r?.completion_tpl as string) ?? 'Standard',
    intern: i ? { id: String(i.id), refNo: String(i.ref_no), status: String(i.status), designation: String(i.designation), offerIssuedAt: iso(i.offer_issued_at), completedAt: iso(i.completed_at), wantsOffer: !!i.wants_offer } : null,
    certificate: c ? { certNo: String(c.cert_no), hash: String(c.verification_hash), issuedAt: iso(c.issued_at)!, revoked: !!c.is_revoked } : null,
  }
}

export const classTimeInput = z.object({
  classStartTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Class start time: HH:MM').nullable().optional(),
  classMinutesPerDay: z.number().int().min(15).max(720).nullable().optional(),
  classDaysPerWeek: z.number().int().min(1).max(7).nullable().optional(),
})
export type ClassTimeInput = z.infer<typeof classTimeInput>

/**
 * Options changeable after registering: the project certificate, the mode of classes and the class time (start, hours a
 * day, days a week; letters: see modules/letters). A new class length moves the finish date (joining date + the course's
 * hours at the new time, off the weekend).
 */
export async function updateRegistrationOptions(tx: Tx, actor: Actor, id: string, v: { projectCertificate: boolean; classModeId: string | null } & ClassTimeInput) {
  assertCan(actor, 'update', 'registration')
  const t = classTimeInput.parse({ classStartTime: v.classStartTime, classMinutesPerDay: v.classMinutesPerDay, classDaysPerWeek: v.classDaysPerWeek })
  const [reg] = await tx.select().from(registrations).where(eq(registrations.id, id)).for('update')
  if (!reg) throw new Error('Registration not found')
  const before = { projectCertificate: reg.projectCertificate, classModeId: reg.classModeId, classStartTime: reg.classStartTime, classMinutesPerDay: reg.classMinutesPerDay, classDaysPerWeek: reg.classDaysPerWeek, expectedEndDate: reg.expectedEndDate ? String(reg.expectedEndDate) : null }
  const time = {
    classStartTime: t.classStartTime === undefined ? reg.classStartTime : t.classStartTime,
    classMinutesPerDay: t.classMinutesPerDay === undefined ? reg.classMinutesPerDay : t.classMinutesPerDay,
    classDaysPerWeek: t.classDaysPerWeek === undefined ? reg.classDaysPerWeek : t.classDaysPerWeek,
  }
  // the class length changed: the finish date follows (only when the course's hours are known)
  let expectedEndDate = before.expectedEndDate
  if (time.classMinutesPerDay !== reg.classMinutesPerDay || time.classDaysPerWeek !== reg.classDaysPerWeek) {
    // a month course at 4 hours a day instead of 2 takes half the months
    const end = courseEndDate(String(reg.joiningDate ?? reg.enrollmentDate), await courseLengthOf(tx, reg.courseId), reg.courseHours, time.classMinutesPerDay, time.classDaysPerWeek)
    if (end) expectedEndDate = end
  }
  const after = { projectCertificate: v.projectCertificate, classModeId: v.classModeId || null, ...time, expectedEndDate }
  await tx.update(registrations).set({ ...after, updatedAt: new Date() }).where(eq(registrations.id, id))
  if (before.classStartTime !== time.classStartTime || before.classMinutesPerDay !== time.classMinutesPerDay || before.classDaysPerWeek !== time.classDaysPerWeek)
    await tx.insert(registrationEvents).values({ registrationId: reg.id, branchId: reg.branchId, byUser: actor.userId, fromStatus: reg.status, toStatus: reg.status,
      note: `Class time changed: ${time.classStartTime ? classWindowText(time.classStartTime, time.classMinutesPerDay) : 'no start time'}, ${time.classMinutesPerDay ? `${time.classMinutesPerDay / 60} h a day` : '—'}, ${time.classDaysPerWeek ?? '—'} days a week` })
  await audit(tx, actor, { action: 'update', entity: 'registration_options', entityId: id, before, after })
}

export async function registrationOptions(tx: Tx, id: string) {
  const [r] = await tx.select({ projectCertificate: registrations.projectCertificate, classModeId: registrations.classModeId, classStartTime: registrations.classStartTime, classMinutesPerDay: registrations.classMinutesPerDay, classDaysPerWeek: registrations.classDaysPerWeek }).from(registrations).where(eq(registrations.id, id))
  return r ?? null
}

export type RegSource = { regNo: string; enquiryNo: string | null; sourceId: string | null; source: string | null; options: { id: string; value: string }[] }

/** The enquiry source of a registration (Edit details): what is set, and the sources to pick from when it is not. */
export async function registrationSource(tx: Tx, actor: Actor, id: string): Promise<RegSource | null> {
  assertCan(actor, 'details', 'registration')
  if (!UUID.test(id)) return null
  const [r] = (await tx.execute<{ reg_no: string; enquiry_no: string | null; source_id: string | null; source: string | null }>(sql`
    select r.reg_no, e.enquiry_no, e.source_id, src.value as source from registrations r
      left join enquiries e on e.id = r.enquiry_id left join lookups src on src.id = e.source_id where r.id = ${id}`)).rows
  if (!r) return null
  const options = r.source_id ? [] : (await tx.execute<{ id: string; value: string }>(sql`
    select id, value from lookups where kind = 'enquiry_source' and is_active order by sort_order, value`)).rows
  return { regNo: r.reg_no, enquiryNo: r.enquiry_no, sourceId: r.source_id, source: r.source, options }
}

/**
 * Sets the enquiry source of a student registered without one (Edit details). Their lead gets the source; one registered
 * directly with no lead gets a lead now (with how they came: a registration link, a random call, a lead, a walk-in),
 * dated on the registration day and marked Joined, so they count in Leads / Random calls and the source reports.
 * A source already set is not changed here.
 */
export async function setRegistrationSource(tx: Tx, actor: Actor, id: string, v: { sourceId: string; kind?: RegOrigin | null }) {
  assertCan(actor, 'details', 'registration')
  const input = z.object({ sourceId: z.string().uuid('Pick the enquiry source'), kind: z.enum(REG_ORIGINS).nullable().optional() }).parse(v)
  const [reg] = await tx.select().from(registrations).where(eq(registrations.id, id)).for('update')
  if (!reg) throw new Error('Registration not found')
  const [src] = await tx.select({ id: lookups.id, value: lookups.value }).from(lookups).where(and(eq(lookups.id, input.sourceId), eq(lookups.kind, 'enquiry_source')))
  if (!src) throw new Error('Pick an enquiry source from the list')
  if (reg.enquiryId) {
    const [enq] = await tx.select({ id: enquiries.id, sourceId: enquiries.sourceId }).from(enquiries).where(eq(enquiries.id, reg.enquiryId)).for('update')
    if (!enq) throw new Error('The lead of this registration is not available')
    if (enq.sourceId) throw new Error('This student already has an enquiry source')
    await tx.update(enquiries).set({ sourceId: src.id }).where(eq(enquiries.id, enq.id))
    await audit(tx, actor, { action: 'update', entity: 'enquiry', entityId: enq.id, before: { sourceId: null }, after: { sourceId: src.id, registrationId: reg.id } })
  } else {
    if (!input.kind) throw new Error('Choose how the student came')
    const [branch] = await tx.select({ code: branches.code }).from(branches).where(eq(branches.id, reg.branchId))
    if (!branch) throw new Error('Branch not found')
    const enquiryId = await originLead(tx, actor, {
      branchId: reg.branchId, branchCode: branch.code, personId: reg.personId, departmentId: reg.departmentId, courseId: reg.courseId, classModeId: reg.classModeId,
      fee: reg.totalFee, kind: input.kind, sourceId: src.id, at: reg.createdAt,
    })
    await tx.update(registrations).set({ enquiryId }).where(eq(registrations.id, reg.id))
    await tx.update(enquiries).set({ actualFee: reg.totalFee }).where(eq(enquiries.id, enquiryId))
    await transitionEnquiry(tx, actor, { enquiryId, to: 'joined', note: `Registered as ${reg.regNo}` }, { byRegistration: true })
  }
  await tx.insert(registrationEvents).values({ registrationId: reg.id, branchId: reg.branchId, byUser: actor.userId, fromStatus: reg.status, toStatus: reg.status, note: `Enquiry source set: ${src.value}` })
  return { source: src.value }
}
