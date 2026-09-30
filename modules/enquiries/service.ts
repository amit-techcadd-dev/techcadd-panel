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

/** Legal status moves (P5). `joined` is final; a `dead` lead can be revived via follow-up. */
export const TRANSITIONS: Record<EnquiryStatus, EnquiryStatus[]> = {
  new: ['contacted', 'follow_up', 'demo', 'joined', 'not_joined', 'dead'],
  contacted: ['follow_up', 'demo', 'joined', 'not_joined', 'dead'],
  follow_up: ['contacted', 'demo', 'joined', 'not_joined', 'dead'],
  demo: ['follow_up', 'joined', 'not_joined', 'dead'],
  not_joined: ['follow_up', 'demo', 'joined', 'dead'],
  joined: [],
  dead: ['follow_up'],
}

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
