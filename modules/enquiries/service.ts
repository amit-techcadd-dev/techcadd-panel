// The ONLY place enquiries are written. Callers pass an open tenant transaction (withTenant).
import { and, desc, eq, ilike, or, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { audit } from '@/lib/audit'
import { assertCan } from '@/lib/auth/permissions'
import { branches, calls, courses, departments, enquiries, enquiryEvents, lookups, personOccupations, persons, users } from '@/lib/db/schema'
import type { EnquiryStatus } from '@/lib/db/schema'
import type { Actor, Tx } from '@/lib/db/withTenant'
import { nextEnquiryNo } from '@/lib/numbering'
import { normalizePhone } from '../people/phone'
import {
  createEnquiryInput, logCallInput, transitionInput,
  type CreateEnquiryInput, type LogCallInput, type TransitionInput,
} from './validators'

export { TRANSITIONS } from './status'
import { TRANSITIONS } from './status'

const needBranch = (actor: Actor) => {
  if (!actor.branchId) throw new Error('Choose a branch first (super admin must act inside a branch)')
  return actor.branchId
}

async function upsertPerson(tx: Tx, branchId: string, p: CreateEnquiryInput['person']) {
  const norm = normalizePhone(p.phone)
  const [existing] = await tx.select().from(persons).where(and(eq(persons.branchId, branchId), eq(persons.phoneNorm, norm)))
  if (existing) return { person: existing, created: false }
  const [created] = await tx
    .insert(persons)
    .values({
      branchId, firstName: p.firstName, lastName: p.lastName ?? null, phone: p.phone,
      phoneNorm: norm, altPhone: p.altPhone ?? null, email: p.email ?? null,
    })
    .returning()
  return { person: created, created: true }
}

export async function createEnquiry(tx: Tx, actor: Actor, raw: CreateEnquiryInput) {
  assertCan(actor.role, 'create', 'enquiry')
  const input = createEnquiryInput.parse(raw)
  const branchId = needBranch(actor)
  const [branch] = await tx.select().from(branches).where(eq(branches.id, branchId))
  if (!branch) throw new Error('Branch not found')

  const { person, created } = await upsertPerson(tx, branchId, input.person)
  if (input.occupation) await tx.insert(personOccupations).values({ personId: person.id, branchId, ...input.occupation })

  const enquiryNo = await nextEnquiryNo(tx, branchId, branch.code)
  const [enq] = await tx
    .insert(enquiries)
    .values({
      enquiryNo, branchId, personId: person.id,
      sourceId: input.sourceId, departmentId: input.departmentId, courseId: input.courseId, classModeId: input.classModeId,
      proposedFee: input.proposedFee, actualFee: input.actualFee, demoBy: input.demoBy,
      assignedTo: input.assignedTo ?? actor.userId,
      expectedJoinDate: input.expectedJoinDate, nextFollowUp: input.followUpDate,
      createdBy: actor.userId,
    })
    .returning()
  await tx.insert(enquiryEvents).values({
    enquiryId: enq.id, branchId, byUser: actor.userId, fromStatus: null, toStatus: 'new',
    followUpDate: input.followUpDate, note: input.remarks,
  })
  await audit(tx, actor, { action: 'create', entity: 'enquiry', entityId: enq.id, after: { enquiryNo, personId: person.id } })
  return { enquiry: enq, person, personWasExisting: !created }
}

export async function transitionEnquiry(tx: Tx, actor: Actor, raw: TransitionInput) {
  assertCan(actor.role, 'update', 'enquiry')
  const input = transitionInput.parse(raw)
  const [enq] = await tx.select().from(enquiries).where(eq(enquiries.id, input.enquiryId)).for('update')
  if (!enq) throw new Error('Enquiry not found')
  if (!TRANSITIONS[enq.status].includes(input.to)) throw new Error(`Illegal status change: ${enq.status} -> ${input.to}`)
  if (input.to === 'not_joined' && !input.notJoinedReasonId) throw new Error('Pick a reason for "Not joined"')
  if (input.to === 'follow_up' && !input.followUpDate) throw new Error('Follow-up needs a date')

  await tx.insert(enquiryEvents).values({
    enquiryId: enq.id, branchId: enq.branchId, byUser: actor.userId,
    fromStatus: enq.status, toStatus: input.to, followUpDate: input.followUpDate, note: input.note,
  })
  const [updated] = await tx
    .update(enquiries)
    .set({
      status: input.to,
      nextFollowUp: input.followUpDate ?? null,
      notJoinedReasonId: input.to === 'not_joined' ? input.notJoinedReasonId : null,
      updatedAt: new Date(),
    })
    .where(eq(enquiries.id, enq.id))
    .returning()
  await audit(tx, actor, { action: 'transition', entity: 'enquiry', entityId: enq.id, before: { status: enq.status }, after: { status: input.to } })
  return updated
}

export async function logCall(tx: Tx, actor: Actor, raw: LogCallInput) {
  assertCan(actor.role, 'create', 'call')
  const input = logCallInput.parse(raw)
  const branchId = needBranch(actor)
  const { person } = await upsertPerson(tx, branchId, input.person)
  if (input.qualification || input.collegeName) {
    // fildes.md "Random call" captures qualification + college: they belong to the person (P2). A caller who names a college is a student.
    const [student] = await tx.select().from(lookups).where(and(eq(lookups.kind, 'occupation_type'), eq(lookups.value, 'Student')))
    if (student) await tx.insert(personOccupations).values({ personId: person.id, branchId, typeId: student.id, qualification: input.qualification, schoolOrCollege: input.collegeName })
  }
  const [call] = await tx
    .insert(calls)
    .values({
      branchId, personId: person.id, receivedBy: actor.userId, departmentId: input.departmentId,
      courseId: input.courseId, proposedFee: input.proposedFee, status: input.status,
      remarks: input.remarks, followUpDate: input.followUpDate,
    })
    .returning()
  await audit(tx, actor, { action: 'create', entity: 'call', entityId: call.id })
  return { call, person }
}

export async function listEnquiries(
  tx: Tx,
  actor: Actor,
  opts: { q?: string; status?: EnquiryStatus; limit?: number; offset?: number } = {},
) {
  assertCan(actor.role, 'read', 'enquiry')
  const src = alias(lookups, 'src')
  const q = opts.q?.trim()
  const where = and(
    opts.status ? eq(enquiries.status, opts.status) : undefined,
    q
      ? or(
          ilike(persons.firstName, `%${q}%`),
          ilike(persons.lastName, `%${q}%`),
          ilike(persons.phone, `%${q}%`),
          ilike(enquiries.enquiryNo, `%${q}%`),
        )
      : undefined,
  )
  const rows = await tx
    .select({
      id: enquiries.id,
      enquiryNo: enquiries.enquiryNo,
      status: enquiries.status,
      createdAt: enquiries.createdAt,
      nextFollowUp: enquiries.nextFollowUp,
      fee: sql<number | null>`coalesce(${enquiries.actualFee}, ${enquiries.proposedFee})`,
      name: sql<string>`trim(${persons.firstName} || ' ' || coalesce(${persons.lastName}, ''))`,
      phone: persons.phone,
      course: courses.title,
      department: departments.name,
      source: src.value,
      staff: users.name,
    })
    .from(enquiries)
    .innerJoin(persons, eq(persons.id, enquiries.personId))
    .leftJoin(courses, eq(courses.id, enquiries.courseId))
    .leftJoin(departments, eq(departments.id, enquiries.departmentId))
    .leftJoin(src, eq(src.id, enquiries.sourceId))
    .leftJoin(users, eq(users.id, enquiries.assignedTo))
    .where(where)
    .orderBy(desc(enquiries.createdAt))
    .limit(opts.limit ?? 25)
    .offset(opts.offset ?? 0)
  const [{ n }] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(enquiries)
    .innerJoin(persons, eq(persons.id, enquiries.personId))
    .where(where)
  return { rows, total: n }
}

export async function enquiryHistory(tx: Tx, actor: Actor, enquiryId: string) {
  assertCan(actor.role, 'read', 'enquiry')
  return tx.select().from(enquiryEvents).where(eq(enquiryEvents.enquiryId, enquiryId)).orderBy(enquiryEvents.at)
}

/** One click from a call to an enquiry: same person, source = "Random call", call is linked so it cannot be promoted twice. */
export async function promoteCall(tx: Tx, actor: Actor, callId: string, extra: { departmentId?: string | null; classModeId?: string | null } = {}) {
  assertCan(actor.role, 'create', 'enquiry')
  const [call] = await tx.select().from(calls).where(eq(calls.id, callId)).for('update')
  if (!call) throw new Error('Call not found')
  if (call.enquiryId) throw new Error('This call is already an enquiry')
  if (!call.personId) throw new Error('Call has no student attached')
  const departmentId = extra.departmentId ?? call.departmentId
  if (!departmentId) throw new Error('Choose a department to create the enquiry')
  const [person] = await tx.select().from(persons).where(eq(persons.id, call.personId))
  const [src] = await tx.select().from(lookups).where(and(eq(lookups.kind, 'enquiry_source'), eq(lookups.value, 'Random call')))
  const r = await createEnquiry(tx, actor, {
    person: { firstName: person.firstName, lastName: person.lastName, phone: person.phone },
    sourceId: src?.id, departmentId, courseId: call.courseId, classModeId: extra.classModeId,
    proposedFee: call.proposedFee, followUpDate: call.followUpDate, remarks: call.remarks,
  })
  await tx.update(calls).set({ enquiryId: r.enquiry.id }).where(eq(calls.id, call.id))
  return r.enquiry
}

export async function listCalls(tx: Tx, actor: Actor, opts: { limit?: number } = {}) {
  assertCan(actor.role, 'read', 'call')
  return tx
    .select({
      id: calls.id, calledAt: calls.calledAt, status: calls.status, remarks: calls.remarks, followUpDate: calls.followUpDate,
      proposedFee: calls.proposedFee, enquiryId: calls.enquiryId, departmentId: calls.departmentId,
      name: sql<string>`trim(${persons.firstName} || ' ' || coalesce(${persons.lastName}, ''))`, phone: persons.phone,
      department: departments.name, course: courses.title, receivedBy: users.name,
    })
    .from(calls)
    .leftJoin(persons, eq(persons.id, calls.personId))
    .leftJoin(departments, eq(departments.id, calls.departmentId))
    .leftJoin(courses, eq(courses.id, calls.courseId))
    .leftJoin(users, eq(users.id, calls.receivedBy))
    .orderBy(desc(calls.calledAt))
    .limit(opts.limit ?? 100)
}
