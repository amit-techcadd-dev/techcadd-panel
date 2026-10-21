// Delete buttons on the lists that had none. Each kind has its own rule; nothing with money behind it, nothing issued
// and no history is removed:
//   transfer         a request not accepted (an accepted one moved the student, their fees and login)
//   share            a class request not attending now (an accepted one is ended first)
//   ticket           a help-desk / internal ticket, with its messages
//   cert_request     a certificate request with no certificate issued from it
//   internship       an internship with no letter issued
//   event            a seminar / workshop nobody signed up for
//   department       a course category nothing uses (no course, batch, lead or registration)
//   lead_category    a lead category no call or lead carries (otherwise: switch it off)
//   help_request     a student's project / study help request
//   branch           a branch with no staff or records yet (one still being set up)
// Each is first copied whole into the Recycle Bin (modules/ops/archive.ts) with its child rows, so it can be put back for 30 days.
// Each runs as the person (row-level security: only rows they can see, in their branch), except a branch: that is
// head office only and runs on the owner connection, like the Recycle Bin's "delete for good".
import { sql } from 'drizzle-orm'
import { z } from 'zod'
import { audit } from '@/lib/audit'
import { can } from '@/lib/auth/permissions'
import { ownerDb } from '@/lib/db/client'
import type { Actor, Tx } from '@/lib/db/withTenant'
import { ARCHIVE_LABEL, archiveRow } from '@/modules/ops/archive'

export const REMOVABLE = ['transfer', 'share', 'ticket', 'cert_request', 'internship', 'event', 'department', 'lead_category', 'help_request'] as const
export type Removable = (typeof REMOVABLE)[number]
const uuid = z.string().uuid()

/** A foreign key still points at the row: say what to do instead. */
const inUse = (e: unknown, msg: string) => {
  if ((e as { code?: string; cause?: { code?: string } })?.code === '23503' || (e as { cause?: { code?: string } })?.cause?.code === '23503') return new Error(msg)
  return e
}
const one = async <T extends Record<string, unknown>>(tx: Tx, q: ReturnType<typeof sql>) => (await tx.execute<T>(q)).rows[0] as T | undefined

export async function removeRecord(tx: Tx, actor: Actor, kind: Removable, rawId: string) {
  if (!REMOVABLE.includes(kind)) throw new Error('Unknown item')
  const id = uuid.parse(rawId)
  const CHILDREN: Partial<Record<Removable, { table: string; col: string }[]>> = { ticket: [{ table: 'support_messages', col: 'ticket_id' }], help_request: [{ table: 'help_offers', col: 'request_id' }] }
  const del = async (table: string, before: Record<string, unknown>, busy = 'It is still used by other records, so it cannot be deleted') => {
    const title = String(before.title ?? before.subject ?? before.name ?? before.reason ?? before.note ?? before.ref_no ?? ARCHIVE_LABEL[kind])
    await tx.execute(sql`savepoint del_row`)
    try {
      await archiveRow(tx, actor, { kind, table, id, title: `${ARCHIVE_LABEL[kind]}: ${title}`, children: CHILDREN[kind] })
      await tx.execute(sql`delete from ${sql.raw(table)} where id = ${id}`)
    } catch (e) { await tx.execute(sql`rollback to savepoint del_row`); throw inUse(e, busy) }
    await audit(tx, actor, { action: 'delete', entity: kind, entityId: id, before })
  }
  const mine = (branchId: string) => !actor.branchId || actor.branchId === branchId

  switch (kind) {
    case 'transfer': {
      const t = await one<{ status: string; from_branch_id: string; to_branch_id: string; reason: string }>(tx, sql`select status, from_branch_id, to_branch_id, reason from registration_transfers where id = ${id} for update`)
      if (!t) throw new Error('Transfer request not found')
      const from = mine(t.from_branch_id) && can(actor, 'create', 'transfer'), to = mine(t.to_branch_id) && can(actor, 'approve', 'transfer')
      if (!from && !to) throw new Error('Forbidden: delete this transfer request')
      if (t.status === 'accepted') throw new Error('An accepted transfer cannot be deleted: the student, their fees and login already moved')
      return del('registration_transfers', t)
    }
    case 'share': {
      const s = await one<{ status: string; from_branch_id: string; to_branch_id: string; note: string }>(tx, sql`select status, from_branch_id, to_branch_id, note from student_shares where id = ${id} for update`)
      if (!s) throw new Error('Class request not found')
      const from = mine(s.from_branch_id) && can(actor, 'create', 'share'), to = mine(s.to_branch_id) && (can(actor, 'approve', 'share') || can(actor, 'assign', 'share'))
      if (!from && !to) throw new Error('Forbidden: delete this class request')
      if (s.status === 'accepted') throw new Error('The student attends these classes now: end the classes first, then delete')
      return del('student_shares', s)
    }
    case 'ticket': {
      const t = await one<{ ticket_no: string; subject: string; created_by: string | null; kind: string }>(tx, sql`select ticket_no, ticket_no || ' · ' || subject as subject, created_by, kind from support_tickets where id = ${id} for update`)
      if (!t) throw new Error('Ticket not found')
      if (!can(actor, 'update', 'helpdesk') && !(t.kind === 'internal' && t.created_by === actor.userId)) throw new Error('Forbidden: delete this ticket')
      return del('support_tickets', t) // its messages go with it
    }
    case 'cert_request': {
      const r = await one<{ status: string; requested_by: string | null; registration_id: string; issued: number; name: string }>(tx, sql`
        select status::text, requested_by, registration_id, (select trim(p.first_name || ' ' || coalesce(p.last_name, '')) || ' · ' || g.reg_no from registrations g join persons p on p.id = g.person_id where g.id = q.registration_id) as name, (select count(*)::int from certificates c where c.request_id = q.id) as issued from certificate_requests q where id = ${id} for update`)
      if (!r) throw new Error('Certificate request not found')
      if (!can(actor, 'approve', 'certificate') && !(can(actor, 'create', 'certificate') && r.requested_by === actor.userId)) throw new Error('Forbidden: delete this certificate request')
      if (r.issued) throw new Error('A certificate was issued from this request, so it cannot be deleted')
      return del('certificate_requests', r)
    }
    case 'internship': {
      const r = await one<{ ref_no: string; name: string; offer_issued_at: string | null; completed_at: string | null; created_by: string | null }>(tx, sql`
        select ref_no, name, offer_issued_at, completed_at, created_by from internships where id = ${id} for update`)
      if (!r) throw new Error('Internship not found')
      if (!can(actor, 'approve', 'internship') && !(can(actor, 'create', 'internship') && r.created_by === actor.userId)) throw new Error('Forbidden: delete this internship')
      if (r.offer_issued_at || r.completed_at) throw new Error('A letter was issued for this internship, so it cannot be deleted: cancel it instead')
      return del('internships', r)
    }
    case 'event': {
      if (!can(actor, 'update', 'event')) throw new Error('Forbidden: delete events')
      const e = await one<{ title: string; joined: number }>(tx, sql`select title, (select count(*)::int from event_participants p where p.event_id = e.id) as joined from events e where id = ${id} for update`)
      if (!e) throw new Error('Event not found')
      if (e.joined) throw new Error(`${e.joined} ${e.joined === 1 ? 'person has' : 'people have'} signed up, so the event cannot be deleted: close its sign-ups instead`)
      return del('events', e)
    }
    case 'department': {
      if (!can(actor, 'update', 'catalog')) throw new Error('Forbidden: delete course categories')
      const d = await one<{ name: string }>(tx, sql`select name from departments where id = ${id} for update`)
      if (!d) throw new Error('Category not found')
      return del('departments', d, 'Courses, batches, leads or students use this category, so it cannot be deleted')
    }
    case 'lead_category': {
      if (!can(actor, 'update', 'catalog')) throw new Error('Forbidden: delete lead categories')
      const c = await one<{ name: string }>(tx, sql`select name from lead_categories where id = ${id} for update`)
      if (!c) throw new Error('Category not found')
      return del('lead_categories', c, 'Calls or leads are in this category, so it cannot be deleted: switch it off instead')
    }
    case 'help_request': {
      const h = await one<{ request_no: string; title: string; branch_id: string }>(tx, sql`select request_no, request_no || ' · ' || title as title, branch_id from help_requests where id = ${id} for update`)
      if (!h) throw new Error('Request not found')
      if (!can(actor, 'update', 'helpdesk') || !mine(h.branch_id)) throw new Error('Forbidden: delete help requests')
      return del('help_requests', h) // the trainers' offers go with it
    }
  }
}

/** Head office deletes a branch that has nothing yet (no staff, students or records): one set up by mistake. */
export async function removeBranch(actor: Actor, rawId: string) {
  if (!can(actor, 'delete', 'branch') || actor.role !== 'super_admin') throw new Error('Forbidden: delete branches')
  const id = uuid.parse(rawId)
  try {
    await ownerDb.transaction(async (tx) => {
      const [b] = (await tx.execute<{ name: string; code: string }>(sql`select name, code from branches where id = ${id} for update`)).rows
      if (!b) throw new Error('Branch not found')
      // a copy to the Recycle Bin first (with its own settings and numbering), then those go with it; staff, students or records keep it
      const rows = [{ table: 'branches', row: (await tx.execute<{ r: unknown }>(sql`select to_jsonb(b) as r from branches b where id = ${id}`)).rows[0].r }]
      for (const t of ['number_sequences', 'settings', 'message_templates'])
        for (const r of (await tx.execute<{ r: unknown }>(sql`select to_jsonb(x) as r from ${sql.raw(t)} x where branch_id = ${id}`)).rows) rows.push({ table: t, row: r.r })
      await tx.execute(sql`insert into recycle_archive (kind, entity_id, branch_id, title, detail, rows, deleted_by) values ('branch', ${id}, null, ${`Branch: ${b.code} · ${b.name}`}, null, ${JSON.stringify(rows)}::jsonb, ${actor.userId})`)
      await tx.execute(sql`delete from number_sequences where branch_id = ${id}`)
      await tx.execute(sql`delete from settings where branch_id = ${id}`)
      await tx.execute(sql`delete from message_templates where branch_id = ${id}`)
      await tx.execute(sql`delete from branches where id = ${id}`)
      await tx.execute(sql`insert into audit_logs (user_id, action, entity, entity_id, before) values (${actor.userId}, 'delete', 'branch', ${id}, ${JSON.stringify(b)}::jsonb)`)
    })
  } catch (e) {
    throw inUse(e, 'This branch has staff or records, so it cannot be deleted')
  }
}
