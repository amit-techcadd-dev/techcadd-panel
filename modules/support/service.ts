// Student help desk and notice board.
// Tickets: a student raises one from the portal (about fees, the course, a certificate...), the branch answers in its
// thread, and either side can close it. The database keeps a student to their own tickets (student RLS) and staff to
// their branch. Announcements: head office posts to every branch or one; a branch manager to their own branch.
import { sql } from 'drizzle-orm'
import { z } from 'zod'
import { audit } from '@/lib/audit'
import type { Actor, Tx } from '@/lib/db/withTenant'

export const TICKET_CATEGORIES = [
  { key: 'fees', label: 'Fees & receipts' },
  { key: 'course', label: 'Course & classes' },
  { key: 'attendance', label: 'Attendance' },
  { key: 'certificate', label: 'Certificate & letters' },
  { key: 'id_card', label: 'ID card' },
  { key: 'login', label: 'Login & portal' },
  { key: 'other', label: 'Something else' },
] as const
export type TicketCategory = (typeof TICKET_CATEGORIES)[number]['key']
export const categoryLabel = (k: string) => TICKET_CATEGORIES.find((c) => c.key === k)?.label ?? k

const isStudent = (a: Actor) => a.role === 'student'
/** Staff who answer tickets: those who handle students' records (accounts, admissions, help desk, managers) — not trainers. */
/** Who answers students' tickets: head office and branch managers only. */
export const canAnswerTickets = (a: Actor) => a.role === 'super_admin' || a.role === 'branch_manager' || !!a.roles?.includes('branch_manager')
/** Who posts announcements: head office, or a branch manager for their branch. */
export const canPostAnnouncements = (a: Actor) => a.role === 'super_admin' || a.role === 'branch_manager' || !!a.roles?.includes('branch_manager')

export type TicketMessage = { id: string; body: string; fromStaff: boolean; author: string | null; at: string }
export type TicketRow = {
  id: string; ticketNo: string; category: string; subject: string; status: 'open' | 'answered' | 'closed'
  createdAt: string; updatedAt: string; closedAt: string | null
  student: string; regNo: string | null; phone: string | null; branch: string | null; registrationId: string | null
  messages: number; lastFromStaff: boolean
}

const body = z.string().trim().min(2, 'Write your message').max(4000, 'The message is too long (4,000 characters at most)')
const raiseInput = z.object({
  registrationId: z.string().uuid().nullable().optional(),
  category: z.enum(TICKET_CATEGORIES.map((c) => c.key) as [TicketCategory, ...TicketCategory[]]),
  subject: z.string().trim().min(3, 'Give it a short subject').max(150),
  body,
})
export type RaiseTicketInput = z.input<typeof raiseInput>

/** A student raises a ticket about one of their enrolments (or in general). The first message opens the thread. */
export async function raiseTicket(tx: Tx, actor: Actor, raw: RaiseTicketInput) {
  if (!isStudent(actor) || !actor.personId) throw new Error('Only a student raises a ticket here')
  const v = raiseInput.parse(raw)
  // the database returns only this student's registrations
  const [reg] = (await tx.execute<{ id: string; branch_id: string }>(sql`
    select id, branch_id from registrations ${v.registrationId ? sql`where id = ${v.registrationId}` : sql``} order by created_at desc limit 1`)).rows
  if (!reg) throw new Error('No enrolment found on your account')
  const [t] = (await tx.execute<{ id: string; ticket_no: string }>(sql`
    insert into support_tickets (branch_id, registration_id, person_id, created_by, category, subject)
    values (${reg.branch_id}, ${reg.id}, ${actor.personId}, ${actor.userId}, ${v.category}, ${v.subject}) returning id, ticket_no`)).rows
  await tx.execute(sql`insert into support_messages (ticket_id, branch_id, author_id, from_staff, body) values (${t.id}, ${reg.branch_id}, ${actor.userId}, false, ${v.body})`)
  await audit(tx, actor, { action: 'raise', entity: 'support_ticket', entityId: t.id, after: { category: v.category, subject: v.subject } })
  return { id: t.id, ticketNo: t.ticket_no }
}

/** A reply in the thread: from the student (the ticket opens again) or from the branch (it is then answered). */
export async function replyTicket(tx: Tx, actor: Actor, ticketId: string, raw: string) {
  const text = body.parse(raw)
  const staff = !isStudent(actor)
  if (staff && !canAnswerTickets(actor)) throw new Error('Forbidden: answer tickets')
  const [t] = (await tx.execute<{ id: string; branch_id: string; status: string; ticket_no: string; person_id: string }>(sql`
    select id, branch_id, status, ticket_no, person_id from support_tickets where id = ${z.string().uuid().parse(ticketId)} for update`)).rows
  if (!t) throw new Error('Ticket not found')
  if (t.status === 'closed' && staff) throw new Error('This ticket is closed')
  await tx.execute(sql`insert into support_messages (ticket_id, branch_id, author_id, from_staff, body) values (${t.id}, ${t.branch_id}, ${actor.userId}, ${staff}, ${text})`)
  await tx.execute(sql`update support_tickets set status = ${staff ? 'answered' : 'open'}, closed_at = null, updated_at = now() where id = ${t.id}`)
  if (staff) await audit(tx, actor, { action: 'answer', entity: 'support_ticket', entityId: t.id })
  return { ticketNo: t.ticket_no, branchId: t.branch_id, personId: t.person_id, staff }
}

export async function closeTicket(tx: Tx, actor: Actor, ticketId: string) {
  if (!isStudent(actor) && !canAnswerTickets(actor)) throw new Error('Forbidden: answer tickets')
  const [t] = (await tx.execute<{ id: string }>(sql`
    update support_tickets set status = 'closed', closed_at = now(), updated_at = now() where id = ${z.string().uuid().parse(ticketId)} and status <> 'closed' returning id`)).rows
  if (!t) throw new Error('Ticket not found, or already closed')
  await audit(tx, actor, { action: 'close', entity: 'support_ticket', entityId: t.id })
}

/** Tickets: a student's own (student RLS), or the branch's for staff (all branches for head office). */
export async function listTickets(tx: Tx, actor: Actor, status?: string): Promise<TicketRow[]> {
  if (!isStudent(actor) && !canAnswerTickets(actor)) throw new Error('Forbidden: read tickets')
  const st = status && ['open', 'answered', 'closed'].includes(status) ? status : null
  const rows = (await tx.execute<Record<string, unknown>>(sql`
    select t.id, t.ticket_no, t.category, t.subject, t.status, t.created_at, t.updated_at, t.closed_at, t.registration_id,
      trim(p.first_name || ' ' || coalesce(p.last_name, '')) as student, p.phone, r.reg_no, b.name as branch,
      (select count(*)::int from support_messages m where m.ticket_id = t.id) as messages,
      coalesce((select m.from_staff from support_messages m where m.ticket_id = t.id order by m.created_at desc limit 1), false) as last_from_staff
    from support_tickets t join persons p on p.id = t.person_id left join registrations r on r.id = t.registration_id left join branches b on b.id = t.branch_id
    ${st ? sql`where t.status = ${st}` : sql``}
    order by (t.status = 'open') desc, t.updated_at desc limit 300`)).rows
  return rows.map((r) => ({
    id: String(r.id), ticketNo: String(r.ticket_no), category: String(r.category), subject: String(r.subject), status: r.status as TicketRow['status'],
    createdAt: new Date(r.created_at as string).toISOString(), updatedAt: new Date(r.updated_at as string).toISOString(), closedAt: r.closed_at ? new Date(r.closed_at as string).toISOString() : null,
    student: String(r.student), regNo: (r.reg_no as string) ?? null, phone: (r.phone as string) ?? null, branch: (r.branch as string) ?? null, registrationId: (r.registration_id as string) ?? null,
    messages: Number(r.messages ?? 0), lastFromStaff: !!r.last_from_staff,
  }))
}

/** A ticket's messages, oldest first. Staff names show to staff; a student sees "<branch> office". */
export async function ticketMessages(tx: Tx, actor: Actor, ticketId: string): Promise<TicketMessage[]> {
  if (!isStudent(actor) && !canAnswerTickets(actor)) throw new Error('Forbidden: read tickets')
  const rows = (await tx.execute<{ id: string; body: string; from_staff: boolean; author: string | null; created_at: string }>(sql`
    select m.id, m.body, m.from_staff, u.name as author, m.created_at from support_messages m left join users u on u.id = m.author_id
    where m.ticket_id = ${z.string().uuid().parse(ticketId)} order by m.created_at`)).rows
  return rows.map((m) => ({ id: m.id, body: m.body, fromStaff: m.from_staff, author: m.author, at: new Date(m.created_at).toISOString() }))
}

// ---- announcements

export type Announcement = { id: string; title: string; body: string; pinned: boolean; endsOn: string | null; branch: string | null; createdAt: string; by: string | null }

const announcementInput = z.object({
  title: z.string().trim().min(3, 'Give it a title').max(150),
  body: z.string().trim().min(3, 'Write the announcement').max(5000),
  pinned: z.boolean().default(false),
  endsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  /** head office: a branch, or null for every branch. Ignored for a branch manager (always their branch). */
  branchId: z.string().uuid().nullable().optional(),
})
export type AnnouncementInput = z.input<typeof announcementInput>

/** What is on the board now (or, with `all`, also the ended ones, for the people who post). Pinned first, newest next. */
export async function listAnnouncements(tx: Tx, actor: Actor, all = false): Promise<Announcement[]> {
  const rows = (await tx.execute<{ id: string; title: string; body: string; pinned: boolean; ends_on: string | null; branch: string | null; created_at: string; by: string | null }>(sql`
    select a.id, a.title, a.body, a.pinned, a.ends_on::text, b.name as branch, a.created_at, u.name as by
    from announcements a left join branches b on b.id = a.branch_id left join users u on u.id = a.created_by
    where a.deleted_at is null ${all ? sql`` : sql`and (a.ends_on is null or a.ends_on >= (now() at time zone 'Asia/Kolkata')::date)`}
      ${!isStudent(actor) && actor.role !== 'super_admin' ? sql`and (a.branch_id is null or a.branch_id = ${actor.branchId}::uuid)` : sql``}
    order by a.pinned desc, a.created_at desc limit 100`)).rows
  return rows.map((r) => ({ id: r.id, title: r.title, body: r.body, pinned: r.pinned, endsOn: r.ends_on, branch: r.branch, createdAt: new Date(r.created_at).toISOString(), by: r.by }))
}

export async function postAnnouncement(tx: Tx, actor: Actor, raw: AnnouncementInput) {
  if (!canPostAnnouncements(actor)) throw new Error('Only head office or a branch manager posts announcements')
  const v = announcementInput.parse(raw)
  const branchId = actor.role === 'super_admin' ? v.branchId ?? null : actor.branchId
  if (actor.role !== 'super_admin' && !branchId) throw new Error('Pick the branch first (top left)')
  const [a] = (await tx.execute<{ id: string }>(sql`
    insert into announcements (branch_id, title, body, pinned, ends_on, created_by) values (${branchId}, ${v.title}, ${v.body}, ${v.pinned}, ${v.endsOn ?? null}, ${actor.userId}) returning id`)).rows
  await audit(tx, actor, { action: 'create', entity: 'announcement', entityId: a.id, after: { title: v.title, branchId } })
  return a
}

export async function setAnnouncementPinned(tx: Tx, actor: Actor, id: string, pinned: boolean) {
  if (!canPostAnnouncements(actor)) throw new Error('Only head office or a branch manager changes announcements')
  const [a] = (await tx.execute<{ id: string }>(sql`update announcements set pinned = ${pinned} where id = ${z.string().uuid().parse(id)} and deleted_at is null returning id`)).rows
  if (!a) throw new Error('Announcement not found (a branch changes only its own)')
}

export async function removeAnnouncement(tx: Tx, actor: Actor, id: string) {
  if (!canPostAnnouncements(actor)) throw new Error('Only head office or a branch manager removes announcements')
  const [a] = (await tx.execute<{ id: string }>(sql`update announcements set deleted_at = now() where id = ${z.string().uuid().parse(id)} and deleted_at is null returning id`)).rows
  if (!a) throw new Error('Announcement not found (a branch removes only its own)')
  await audit(tx, actor, { action: 'delete', entity: 'announcement', entityId: a.id })
}

