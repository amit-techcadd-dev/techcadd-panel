// The ONLY place registrations are written. Callers pass an open tenant transaction (withTenant).
import { and, desc, eq, ilike, or, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { audit } from '@/lib/audit'
import { assertCan } from '@/lib/auth/permissions'
import { branches, courses, departments, enquiries, lookups, personOccupations, persons, registrationEvents, registrations } from '@/lib/db/schema'
import type { Actor, Tx } from '@/lib/db/withTenant'
import { nextRegNo } from '@/lib/numbering'
import { transitionEnquiry } from '../enquiries/service'
import { postCharge } from '../fees/service'
import { upsertPerson } from '../people/upsert'
import { REG_TRANSITIONS } from './status'
import {
  createRegistrationInput, regTransitionInput,
  type CreateRegistrationInput, type RegTransitionInput,
} from './validators'

export { REG_TRANSITIONS } from './status'

const needBranch = (actor: Actor) => {
  if (!actor.branchId) throw new Error('Choose a branch first (super admin must act inside a branch)')
  return actor.branchId
}

export async function createRegistration(tx: Tx, actor: Actor, raw: CreateRegistrationInput) {
  assertCan(actor.role, 'create', 'registration')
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

  if (input.enquiryId) {
    // Convert an enquiry: everything already captured is reused, nothing is retyped (P2).
    const [enq] = await tx.select().from(enquiries).where(eq(enquiries.id, input.enquiryId)).for('update')
    if (!enq) throw new Error('Enquiry not found')
    if (enq.status === 'dead') throw new Error('This enquiry is marked dead - revive it before registering')
    const [already] = await tx.select({ id: registrations.id }).from(registrations).where(eq(registrations.enquiryId, enq.id))
    if (already) throw new Error('This enquiry already has a registration')
    enquiryId = enq.id
    personId = enq.personId
    departmentId ??= enq.departmentId
    courseId ??= enq.courseId
    classModeId ??= enq.classModeId
    totalFee ??= enq.actualFee ?? enq.proposedFee
  } else {
    personId = (await upsertPerson(tx, branchId, input.person!)).person.id
  }

  if (!departmentId) throw new Error('Department is required')
  if (!totalFee || totalFee <= 0) throw new Error('Total fee is required')

  if (input.kind === 'upgrade') {
    if (!input.previousRegistrationId) throw new Error('An upgrade must point to the previous registration')
    const [prev] = await tx.select().from(registrations).where(eq(registrations.id, input.previousRegistrationId))
    if (!prev || prev.personId !== personId) throw new Error('Previous registration must belong to the same student')
  }

  // Personal details belong to the person - update them there, once (P2).
  const prof = input.profile
  if (prof) {
    const patch = Object.fromEntries(
      Object.entries({ fatherName: prof.fatherName, dob: prof.dob, altPhone: prof.altPhone, guardianPhone: prof.guardianPhone, email: prof.email, address: prof.address })
        .filter(([, v]) => v != null && v !== ''),
    )
    if (Object.keys(patch).length) await tx.update(persons).set(patch).where(eq(persons.id, personId))
  }
  if (input.occupation) await tx.insert(personOccupations).values({ personId, branchId, ...input.occupation })

  const regNo = await nextRegNo(tx, branchId, branch.code)
  const [reg] = await tx
    .insert(registrations)
    .values({
      regNo, branchId, personId, enquiryId, kind: input.kind, previousRegistrationId: input.previousRegistrationId ?? null,
      departmentId, courseId, classModeId, enrollmentDate: input.enrollmentDate, totalFee, createdBy: actor.userId,
    })
    .returning()
  await postCharge(tx, actor, { id: reg.id, branchId, totalFee })
  await tx.insert(registrationEvents).values({ registrationId: reg.id, branchId, byUser: actor.userId, fromStatus: null, toStatus: 'active', note: enquiryId ? 'Converted from enquiry' : 'Direct registration' })

  if (enquiryId) {
    await tx.update(enquiries).set({ actualFee: totalFee }).where(eq(enquiries.id, enquiryId))
    const [enq] = await tx.select({ status: enquiries.status }).from(enquiries).where(eq(enquiries.id, enquiryId))
    if (enq.status !== 'joined') await transitionEnquiry(tx, actor, { enquiryId, to: 'joined', note: `Registered as ${regNo}` })
  }
  await audit(tx, actor, { action: 'create', entity: 'registration', entityId: reg.id, after: { regNo, personId, totalFee } })
  return reg
}

export async function transitionRegistration(tx: Tx, actor: Actor, raw: RegTransitionInput) {
  assertCan(actor.role, 'update', 'registration')
  const input = regTransitionInput.parse(raw)
  const [reg] = await tx.select().from(registrations).where(eq(registrations.id, input.registrationId)).for('update')
  if (!reg) throw new Error('Registration not found')
  if (!REG_TRANSITIONS[reg.status].includes(input.to)) throw new Error(`Illegal status change: ${reg.status} -> ${input.to}`)
  if ((input.to === 'discontinued' || input.to === 'on_hold') && !input.note?.trim()) throw new Error('A reason is required')
  if (reg.status === 'discontinued') assertCan(actor.role, 'approve', 'registration') // reactivation

  await tx.insert(registrationEvents).values({ registrationId: reg.id, branchId: reg.branchId, byUser: actor.userId, fromStatus: reg.status, toStatus: input.to, note: input.note })
  const [updated] = await tx.update(registrations).set({ status: input.to, updatedAt: new Date() }).where(eq(registrations.id, reg.id)).returning()
  await audit(tx, actor, { action: 'transition', entity: 'registration', entityId: reg.id, before: { status: reg.status }, after: { status: input.to } })
  return updated
}

export async function listRegistrations(
  tx: Tx,
  actor: Actor,
  opts: { q?: string; status?: (typeof registrations.$inferSelect)['status']; limit?: number; offset?: number } = {},
) {
  assertCan(actor.role, 'read', 'registration')
  const mode = alias(lookups, 'mode')
  const q = opts.q?.trim()
  const where = and(
    opts.status ? eq(registrations.status, opts.status) : undefined,
    q ? or(ilike(persons.firstName, `%${q}%`), ilike(persons.lastName, `%${q}%`), ilike(persons.phone, `%${q}%`), ilike(registrations.regNo, `%${q}%`), ilike(registrations.legacyRegNo, `%${q}%`)) : undefined,
  )
  const rows = await tx
    .select({
      id: registrations.id, enquiryId: registrations.enquiryId, regNo: registrations.regNo, status: registrations.status, kind: registrations.kind,
      enrollmentDate: registrations.enrollmentDate, totalFee: registrations.totalFee,
      name: sql<string>`trim(${persons.firstName} || ' ' || coalesce(${persons.lastName}, ''))`,
      phone: persons.phone, department: departments.name, course: courses.title, mode: mode.value,
    })
    .from(registrations)
    .innerJoin(persons, eq(persons.id, registrations.personId))
    .innerJoin(departments, eq(departments.id, registrations.departmentId))
    .leftJoin(courses, eq(courses.id, registrations.courseId))
    .leftJoin(mode, eq(mode.id, registrations.classModeId))
    .where(where)
    .orderBy(desc(registrations.createdAt))
    .limit(opts.limit ?? 25)
    .offset(opts.offset ?? 0)
  const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(registrations).innerJoin(persons, eq(persons.id, registrations.personId)).where(where)
  return { rows, total: n }
}

export async function registrationHistory(tx: Tx, actor: Actor, registrationId: string) {
  assertCan(actor.role, 'read', 'registration')
  return tx.select().from(registrationEvents).where(eq(registrationEvents.registrationId, registrationId)).orderBy(registrationEvents.at)
}

/** Active registrations matching a search, for pickers (e.g. "add a student to a batch"). Max 20. */
export async function searchActiveRegistrations(tx: Tx, actor: Actor, q: string) {
  assertCan(actor.role, 'read', 'registration')
  const like = `%${q.trim()}%`
  const res = await tx.execute<{ id: string; reg_no: string; name: string }>(sql`
    select r.id, r.reg_no, trim(p.first_name || ' ' || coalesce(p.last_name, '')) as name
    from registrations r join persons p on p.id = r.person_id
    where r.status = 'active' and (${q.trim() === ''} or p.first_name ilike ${like} or p.last_name ilike ${like} or p.phone ilike ${like} or r.reg_no ilike ${like} or r.legacy_reg_no ilike ${like})
    order by r.created_at desc limit 20`)
  return res.rows.map((r) => ({ id: r.id, label: `${r.reg_no} · ${r.name}` }))
}
