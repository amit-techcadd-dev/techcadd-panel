// Correcting a student's own details (Registrations → Edit details): name, date of birth, gender, mobile, e-mail, and -
// with "See personal details" - parents' names, address and the other numbers. The student is one person record
// (persons), so every registration, enquiry and the portal show the change at once. A certificate already issued reads
// the name from here too: it shows the corrected name with the same number, link and QR (nothing is reissued).
import { and, eq, ne, sql } from 'drizzle-orm'
import { z } from 'zod'
import { audit } from '@/lib/audit'
import { assertCan, can } from '@/lib/auth/permissions'
import { persons, registrationEvents, registrations } from '@/lib/db/schema'
import type { Actor, Tx } from '@/lib/db/withTenant'
import { formatPhone, isValidPhone, normalizePhone, PHONE_ERROR } from '@/modules/people/phone'
import { moveLoginEmail } from '@/modules/users/login-email'

const ISO = /^\d{4}-\d{2}-\d{2}$/
const text = (max: number) => z.string().trim().max(max).optional().nullable().transform((v) => (v ? v : null))
const phoneOpt = z.string().trim().optional().nullable().refine((v) => !v || isValidPhone(v), PHONE_ERROR).transform((v) => (v ? formatPhone(v) : null))

export const studentDetailsInput = z.object({
  firstName: z.string().trim().min(1, 'Enter the first name').max(80),
  lastName: text(80),
  gender: z.enum(['male', 'female', 'other']).optional().nullable().or(z.literal('')).transform((v) => v || null),
  dob: z.string().optional().nullable().transform((v) => v || null).refine((v) => v === null || ISO.test(v), 'Pick the date of birth'),
  phone: z.string().trim().refine(isValidPhone, PHONE_ERROR).transform(formatPhone),
  email: z.string().trim().toLowerCase().optional().nullable().transform((v) => v || null).refine((v) => v === null || z.string().email().safeParse(v).success, 'Enter a valid e-mail'),
  // personal details: only with "See personal details"
  fatherName: text(80),
  motherName: text(80),
  altPhone: phoneOpt,
  guardianPhone: phoneOpt,
  address: text(400),
  note: text(300),
})
export type StudentDetailsInput = z.input<typeof studentDetailsInput>

const PERSONAL = ['fatherName', 'motherName', 'altPhone', 'guardianPhone', 'address'] as const
const BASIC = ['firstName', 'lastName', 'gender', 'dob', 'phone', 'email'] as const

/** Saves the corrected details of the student of a registration. Returns what changed and whether a certificate shows it. */
export async function updateStudentDetails(tx: Tx, actor: Actor, registrationId: string, raw: StudentDetailsInput) {
  assertCan(actor, 'details', 'registration')
  const input = studentDetailsInput.parse(raw)
  const pii = can(actor, 'pii', 'registration')
  const [reg] = await tx.select({ id: registrations.id, personId: registrations.personId, branchId: registrations.branchId, status: registrations.status }).from(registrations).where(eq(registrations.id, registrationId))
  if (!reg) throw new Error('Registration not found')
  const [p] = await tx.select().from(persons).where(eq(persons.id, reg.personId)).for('update')
  if (!p) throw new Error('Student not found')

  const before: Record<string, unknown> = {}, after: Record<string, unknown> = {}
  const cur = p as unknown as Record<string, unknown>
  const norm = (v: unknown) => (v === undefined || v === '' ? null : v instanceof Date ? v.toISOString().slice(0, 10) : v)
  for (const k of [...BASIC, ...(pii ? PERSONAL : [])]) {
    const now = norm((input as Record<string, unknown>)[k])
    const was = norm(k === 'dob' && cur.dob ? String(cur.dob).slice(0, 10) : cur[k])
    if (now !== was) { before[k] = was; after[k] = now }
  }
  if (!Object.keys(after).length) throw new Error('Nothing was changed')

  // the mobile number is how the branch finds a student: two students of the branch cannot share it
  if ('phone' in after) {
    const [other] = await tx.select({ id: persons.id }).from(persons)
      .where(and(eq(persons.branchId, p.branchId), eq(persons.phoneNorm, normalizePhone(input.phone)), ne(persons.id, p.id)))
    if (other) throw new Error('Another student of this branch already has this mobile number')
  }

  const set: Record<string, unknown> = {}
  for (const k of Object.keys(after)) set[k] = after[k]
  if ('phone' in after) set.phoneNorm = normalizePhone(input.phone)
  await tx.update(persons).set(set).where(eq(persons.id, p.id))
  // the e-mail is the portal login: it moves too, and the student is told
  const login = 'email' in after ? await moveLoginEmail(tx, actor, p.id, input.email) : null

  const certificate = (await tx.execute<{ cert_no: string }>(sql`
    select ce.cert_no from certificates ce join registrations r on r.id = ce.registration_id
    where r.person_id = ${p.id} and not ce.is_revoked order by ce.issued_at desc limit 1`)).rows[0]?.cert_no ?? null
  const nameChanged = 'firstName' in after || 'lastName' in after
  const fields = Object.keys(after)
  await tx.insert(registrationEvents).values({
    registrationId: reg.id, branchId: reg.branchId, byUser: actor.userId, fromStatus: reg.status, toStatus: reg.status,
    note: `Student details corrected: ${fields.join(', ')}${input.note ? ` (${input.note})` : ''}${nameChanged && certificate ? ` - certificate ${certificate} now shows the new name` : ''}${login ? ' - the portal login moved to the new e-mail' : ''}`,
  })
  // personal details are written to the log by name of field only (who changed what, not the values)
  const masked = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, (PERSONAL as readonly string[]).includes(k) ? (v ? '(set)' : null) : v]))
  await audit(tx, actor, { action: 'update', entity: 'student_details', entityId: p.id, before: masked(before), after: { ...masked(after), registrationId: reg.id, note: input.note } })
  return { fields, nameChanged, certificate, loginEmail: login?.to ?? null, name: [input.firstName, input.lastName].filter(Boolean).join(' ') }
}
