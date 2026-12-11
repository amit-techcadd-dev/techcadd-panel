// Correcting an issued certificate before it is locked (migration 0130g). The student sees it as soon as it is issued;
// until it is printed (which locks it) or locked by hand, someone who issues certificates can correct what it prints:
// the course name, the tools / modules, the issue date, the course dates and the hours. Locked: revoke and issue again.
// The number, the link (QR) and the issue moment never change.
import { sql } from 'drizzle-orm'
import { z } from 'zod'
import { audit } from '@/lib/audit'
import { assertCan, can } from '@/lib/auth/permissions'
import type { Actor, Tx } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'
import { certificateWording } from './service'

export type CertEdit = {
  id: string; certNo: string; name: string; locked: boolean; lockedAt: string | null; revoked: boolean
  courseTitle: string; tools: string[]; toolsLabel: string; issuedOn: string; joinedOn: string; endedOn: string | null; hours: number | null
}

/** What the certificate prints now (the corrections, else the registration's own), for the edit form. */
export async function certificateForEdit(tx: Tx, actor: Actor, id: string): Promise<CertEdit> {
  assertCan(actor, 'read', 'certificate')
  const [c] = (await tx.execute<{ id: string; cert_no: string; name: string; locked_at: string | null; is_revoked: boolean; registration_id: string; course_title: string | null; course: string | null; tools: string[] | null; tools_label: string | null; issued_on: string; joined_on: string; ended_on: string | null; hours: number | null }>(sql`
    select ce.id, ce.cert_no, trim(p.first_name || ' ' || coalesce(p.last_name, '')) as name, ce.locked_at::text, ce.is_revoked, ce.registration_id,
      ce.course_title, coalesce(co.title, r.custom_course_title, d.name) as course, ce.tools, ce.tools_label,
      coalesce(ce.issued_on, (ce.issued_at at time zone 'Asia/Kolkata')::date)::text as issued_on,
      coalesce(ce.joined_on, r.joining_date, r.enrollment_date)::text as joined_on, coalesce(ce.ended_on, ce.issued_on, (ce.issued_at at time zone 'Asia/Kolkata')::date)::text as ended_on,
      coalesce(ce.hours, r.course_hours) as hours
    from certificates ce join registrations r on r.id = ce.registration_id join persons p on p.id = r.person_id
      left join courses co on co.id = r.course_id left join departments d on d.id = r.department_id
    where ce.id = ${z.string().uuid().parse(id)}`)).rows
  if (!c) throw new Error('Certificate not found')
  const wording = c.tools?.length ? null : await certificateWording(tx, c.registration_id)
  return {
    id: c.id, certNo: c.cert_no, name: c.name, locked: !!c.locked_at, lockedAt: c.locked_at, revoked: c.is_revoked,
    courseTitle: c.course_title ?? c.course ?? '', tools: c.tools?.length ? c.tools : wording?.tools ?? [], toolsLabel: c.tools_label ?? wording?.toolsLabel ?? 'Tools',
    issuedOn: c.issued_on, joinedOn: c.joined_on, endedOn: c.ended_on, hours: c.hours,
  }
}

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a date')
export const certEditInput = z.object({
  courseTitle: z.string().trim().min(2, 'Write the course name').max(150),
  tools: z.array(z.string().trim().min(1).max(60)).max(30),
  toolsLabel: z.enum(['Tools', 'Modules']),
  issuedOn: day, joinedOn: day, endedOn: day.nullable(),
  hours: z.number().int().min(1).max(10000).nullable(),
}).refine((v) => v.issuedOn <= todayIST(), { message: 'The issue date cannot be in the future', path: ['issuedOn'] })
  .refine((v) => !v.endedOn || v.endedOn >= v.joinedOn, { message: 'The course cannot end before it started', path: ['endedOn'] })
export type CertEditInput = z.input<typeof certEditInput>

/** Head office's "Correct after printing": a locked certificate can still be corrected (and printed again). */
export const mayCorrectLocked = (actor: Actor) => can(actor, 'update', 'certificate') && actor.role === 'super_admin'

/** Corrects what a certificate prints: until it is locked, whoever issues; after, head office only. */
export async function editCertificate(tx: Tx, actor: Actor, id: string, raw: CertEditInput) {
  const v = certEditInput.parse(raw)
  const before = await certificateForEdit(tx, actor, id)
  if (before.revoked) throw new Error('This certificate was revoked')
  if (before.locked) {
    if (!mayCorrectLocked(actor)) throw new Error('This certificate is locked (printed): head office can correct it, or revoke it and issue it again')
  } else assertCan(actor, 'approve', 'certificate')
  await tx.execute(sql`update certificates set course_title = ${v.courseTitle}, tools = ${v.tools.length ? sql`${`{${v.tools.map((t) => `"${t.replace(/["\\]/g, '')}"`).join(',')}}`}::text[]` : sql`null`},
    tools_label = ${v.toolsLabel}, issued_on = ${v.issuedOn}::date, joined_on = ${v.joinedOn}::date, ended_on = ${v.endedOn}::date, hours = ${v.hours}
    where id = ${before.id}`)
  await audit(tx, actor, { action: before.locked ? 'correct_after_print' : 'correct', entity: 'certificate', entityId: before.id, before: { courseTitle: before.courseTitle, tools: before.tools, issuedOn: before.issuedOn, joinedOn: before.joinedOn, endedOn: before.endedOn, hours: before.hours }, after: v })
}

export const mayLockCertificate = (actor: Actor) => can(actor, 'approve', 'certificate') || can(actor, 'update', 'printing')

/** Who may ask for an issued certificate to be printed: whoever requests or issues certificates, or prints them. */
export const mayRequestPrinting = (actor: Actor) => can(actor, 'create', 'certificate') || mayLockCertificate(actor)

/**
 * "Request printing": the certificate goes to Print Certificates (only these show there). Asking locks it as well, so
 * what it prints can no longer change (head office can still correct it). Asking again does nothing.
 */
export async function requestPrinting(tx: Tx, actor: Actor, id: string) {
  if (!mayRequestPrinting(actor)) assertCan(actor, 'create', 'certificate')
  const c = await certificateForEdit(tx, actor, id)
  if (c.revoked) throw new Error('This certificate was revoked')
  const [r] = (await tx.execute<{ id: string }>(sql`update certificates set print_requested_at = now(), print_requested_by = ${actor.userId},
      locked_at = coalesce(locked_at, now()), locked_by = case when locked_at is null then ${actor.userId}::uuid else locked_by end
    where id = ${c.id} and print_requested_at is null and not is_revoked returning id`)).rows
  if (!r) return
  await audit(tx, actor, { action: 'request_print', entity: 'certificate', entityId: c.id, after: { certNo: c.certNo } })
}

/** Locks it by hand (printing locks it by itself): nothing it prints can change after this. */
export async function lockCertificate(tx: Tx, actor: Actor, id: string) {
  if (!mayLockCertificate(actor)) assertCan(actor, 'approve', 'certificate')
  const c = await certificateForEdit(tx, actor, id)
  if (c.locked) return
  if (c.revoked) throw new Error('This certificate was revoked')
  await tx.execute(sql`update certificates set locked_at = now(), locked_by = ${actor.userId} where id = ${c.id} and locked_at is null`)
  await audit(tx, actor, { action: 'lock', entity: 'certificate', entityId: c.id, after: { certNo: c.certNo } })
}
