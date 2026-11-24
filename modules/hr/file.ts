// The employee file (migration 0136): personal details (date of birth, gender, blood group, address, emergency
// contact) and documents. Personal data: only the person themselves and "See personal details" (staff:pii) see them;
// the database (RLS) has the last word. Birthdays and work anniversaries come through hr_celebrations(): names and the
// day only, for everyone of the branch.
import { createHash } from 'node:crypto'
import { desc, eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import { audit } from '@/lib/audit'
import { assertCan, can } from '@/lib/auth/permissions'
import { hrEmployeeFiles, hrEmployeePersonal, hrEmployees } from '@/lib/db/schema'
import type { Actor, Tx } from '@/lib/db/withTenant'
import { sniffMime } from '@/modules/documents/service'

const UUID = /^[0-9a-f-]{36}$/i
const ISO = /^\d{4}-\d{2}-\d{2}$/
export const MAX_HR_FILE_BYTES = 5 * 1024 * 1024
export const MAX_HR_FILES = 30

export type Personal = { dateOfBirth: string | null; gender: string | null; bloodGroup: string | null; address: string | null; emergencyName: string | null; emergencyPhone: string | null }
export type HrFileRow = { id: string; label: string; fileName: string; mime: string; sizeBytes: number; uploadedAt: string }

const opt = (max: number) => z.string().trim().max(max).optional().nullable().transform((v) => v || null)
export const personalInput = z.object({
  dateOfBirth: z.string().optional().nullable().transform((v) => v || null).refine((v) => v === null || ISO.test(v), 'Date of birth: pick a date'),
  gender: z.enum(['female', 'male', 'other']).optional().nullable().or(z.literal('')).transform((v) => v || null),
  bloodGroup: z.enum(['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']).optional().nullable().or(z.literal('')).transform((v) => v || null),
  address: opt(500),
  emergencyName: opt(100),
  emergencyPhone: z.string().trim().optional().nullable().transform((v) => v || null).refine((v) => v === null || /^[0-9+ -]{6,20}$/.test(v), 'Emergency phone: digits only'),
})
export type PersonalInput = z.input<typeof personalInput>

/** One's own (no tick) or someone's (staff:pii) personal details and documents. */
export async function employeeFile(tx: Tx, actor: Actor, userId: string): Promise<{ personal: Personal; files: HrFileRow[] }> {
  if (!UUID.test(userId)) throw new Error('Employee not found')
  if (userId !== actor.userId) assertCan(actor, 'pii', 'staff')
  const [p] = await tx.select().from(hrEmployeePersonal).where(eq(hrEmployeePersonal.userId, userId))
  const files = await tx.select({ id: hrEmployeeFiles.id, label: hrEmployeeFiles.label, fileName: hrEmployeeFiles.fileName, mime: hrEmployeeFiles.mime, sizeBytes: hrEmployeeFiles.sizeBytes, uploadedAt: hrEmployeeFiles.uploadedAt })
    .from(hrEmployeeFiles).where(eq(hrEmployeeFiles.userId, userId)).orderBy(desc(hrEmployeeFiles.uploadedAt))
  return {
    personal: { dateOfBirth: p?.dateOfBirth ? String(p.dateOfBirth) : null, gender: p?.gender ?? null, bloodGroup: p?.bloodGroup ?? null, address: p?.address ?? null, emergencyName: p?.emergencyName ?? null, emergencyPhone: p?.emergencyPhone ?? null },
    files: files.map((f) => ({ ...f, uploadedAt: f.uploadedAt.toISOString() })),
  }
}

async function profileOf(tx: Tx, userId: string) {
  if (!UUID.test(userId)) throw new Error('Employee not found')
  const [e] = await tx.select({ userId: hrEmployees.userId, branchId: hrEmployees.branchId }).from(hrEmployees).where(eq(hrEmployees.userId, userId))
  if (!e) throw new Error('Employee not found')
  return e
}

export async function savePersonal(tx: Tx, actor: Actor, userId: string, raw: PersonalInput) {
  assertCan(actor, 'pii', 'staff')
  const e = await profileOf(tx, userId)
  const p = personalInput.parse(raw)
  if (p.dateOfBirth && p.dateOfBirth > new Date().toISOString().slice(0, 10)) throw new Error('The date of birth cannot be in the future')
  await tx.insert(hrEmployeePersonal).values({ userId: e.userId, branchId: e.branchId, ...p, updatedBy: actor.userId })
    .onConflictDoUpdate({ target: hrEmployeePersonal.userId, set: { ...p, branchId: e.branchId, updatedBy: actor.userId, updatedAt: new Date() } })
  // what changed, never the values themselves (they are personal data): the audit log is read more widely
  await audit(tx, actor, { action: 'update', entity: 'hr_employee_personal', entityId: e.userId, after: { fields: Object.entries(p).filter(([, v]) => v !== null).map(([k]) => k) } })
}

export async function uploadEmployeeFile(tx: Tx, actor: Actor, raw: { userId: string; label: string; fileName: string; bytes: Buffer }) {
  assertCan(actor, 'pii', 'staff')
  const e = await profileOf(tx, raw.userId)
  const bytes = raw.bytes
  if (!bytes.length) throw new Error('The file is empty')
  if (bytes.length > MAX_HR_FILE_BYTES) throw new Error('Files must be 5 MB or smaller')
  const mime = sniffMime(bytes)
  if (!mime || !['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(mime)) throw new Error('A document must be a PDF or a picture (JPG, PNG, WebP)')
  const label = String(raw.label ?? '').trim().slice(0, 80)
  if (!label) throw new Error('Say what the document is (e.g. Offer letter)')
  const [{ n }] = (await tx.execute<{ n: number }>(sql`select count(*)::int as n from hr_employee_files where user_id = ${e.userId}`)).rows
  if (Number(n) >= MAX_HR_FILES) throw new Error(`At most ${MAX_HR_FILES} documents per employee`)
  const fileName = (raw.fileName.trim() || 'document').slice(0, 200).replace(/[\/\r\n"]/g, '_')
  const [f] = await tx.insert(hrEmployeeFiles).values({
    userId: e.userId, branchId: e.branchId, label, fileName, mime, sizeBytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), data: bytes, uploadedBy: actor.userId,
  }).returning({ id: hrEmployeeFiles.id })
  await audit(tx, actor, { action: 'create', entity: 'hr_employee_file', entityId: f.id, after: { userId: e.userId, label, fileName, mime, sizeBytes: bytes.length } })
  return f
}

export async function deleteEmployeeFile(tx: Tx, actor: Actor, id: string) {
  assertCan(actor, 'pii', 'staff')
  if (!UUID.test(id)) throw new Error('Document not found')
  const [f] = await tx.delete(hrEmployeeFiles).where(eq(hrEmployeeFiles.id, id)).returning({ id: hrEmployeeFiles.id, userId: hrEmployeeFiles.userId, label: hrEmployeeFiles.label, fileName: hrEmployeeFiles.fileName })
  if (!f) throw new Error('Document not found')
  await audit(tx, actor, { action: 'delete', entity: 'hr_employee_file', entityId: f.id, before: f })
}

/** The document itself: one's own, or with "See personal details" (RLS decides; not found otherwise). */
export async function getEmployeeFile(tx: Tx, actor: Actor, id: string) {
  if (!UUID.test(id)) return null
  const [f] = await tx.select().from(hrEmployeeFiles).where(eq(hrEmployeeFiles.id, id))
  if (!f || (f.userId !== actor.userId && !can(actor, 'pii', 'staff'))) return null
  return f
}

export type Celebration = { userId: string; name: string; kind: 'birthday' | 'anniversary'; day: string }

/** Birthdays and work anniversaries of the actor's branch between two days (names and day only). */
export async function celebrations(tx: Tx, actor: Actor, from: string, to: string): Promise<Celebration[]> {
  if (!actor.branchId || !ISO.test(from) || !ISO.test(to)) return []
  const r = await tx.execute<{ user_id: string; name: string; kind: 'birthday' | 'anniversary'; day: string }>(sql`select user_id, name, kind, day::text as day from hr_celebrations(${actor.branchId}::uuid, ${from}::date, ${to}::date)`)
  return r.rows.map((x) => ({ userId: x.user_id, name: x.name, kind: x.kind, day: x.day }))
}
