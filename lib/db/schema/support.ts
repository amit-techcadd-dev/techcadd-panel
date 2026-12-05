import { sql } from 'drizzle-orm'
import { boolean, date, index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { branches, users } from './core'
import { persons } from './admissions'
import { registrations } from './registrations'

// Student help: a student raises a ticket from the portal, the branch answers in its thread.
// status: open (waiting for the branch) -> answered (waiting for the student) -> closed
export const supportTickets = pgTable('support_tickets', {
  id: uuid('id').primaryKey().defaultRandom(),
  ticketNo: text('ticket_no').notNull().default(sql`'TKT-' || lpad(nextval('support_ticket_seq')::text, 5, '0')`), // TKT-00001, set by the database
  branchId: uuid('branch_id').notNull().references(() => branches.id),
  registrationId: uuid('registration_id').references(() => registrations.id),
  personId: uuid('person_id').references(() => persons.id), // the student (null on an internal ticket)
  createdBy: uuid('created_by').references(() => users.id),
  kind: text('kind').notNull().default('student'), // student | internal (raised by staff)
  category: text('category').notNull(), // student: fees | course | ...; internal: it | accounts | ...
  subject: text('subject').notNull(),
  status: text('status').notNull().default('open'),
  priority: text('priority').notNull().default('normal'), // low | normal | high | urgent
  assignedTo: uuid('assigned_to').references(() => users.id),
  assignedAt: timestamp('assigned_at', { withTimezone: true }),
  dueAt: timestamp('due_at', { withTimezone: true }), // SLA: a reply is due by then, while it waits for the branch
  firstReplyAt: timestamp('first_reply_at', { withTimezone: true }),
  escalationLevel: integer('escalation_level').notNull().default(0), // 0 none, 1 branch manager, 2 head office
  escalatedAt: timestamp('escalated_at', { withTimezone: true }),
  escalationNote: text('escalation_note'),
  toHeadOffice: boolean('to_head_office').notNull().default(false), // an internal ticket for head office
  rating: integer('rating'), // 1-5, from whoever raised it
  ratingNote: text('rating_note'),
  ratedAt: timestamp('rated_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  closedAt: timestamp('closed_at', { withTimezone: true }),
},
  (t) => [index('support_tickets_due_idx').on(t.status, t.dueAt), index('support_tickets_created_by_idx').on(t.createdBy), uniqueIndex('support_tickets_no_uq').on(t.ticketNo), index('support_tickets_branch_idx').on(t.branchId, t.status, t.updatedAt), index('support_tickets_person_idx').on(t.personId), index('support_tickets_assigned_idx').on(t.assignedTo, t.status), index('support_tickets_registration_idx').on(t.registrationId)])

export const supportMessages = pgTable('support_messages', {
  id: uuid('id').primaryKey().defaultRandom(),
  ticketId: uuid('ticket_id').notNull().references(() => supportTickets.id, { onDelete: 'cascade' }),
  branchId: uuid('branch_id').notNull().references(() => branches.id),
  authorId: uuid('author_id').references(() => users.id),
  fromStaff: boolean('from_staff').notNull().default(false),
  body: text('body').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
},
  (t) => [index('support_messages_ticket_idx').on(t.ticketId, t.createdAt)])

// The notice board students see: head office posts to every branch (branchId null) or one; a branch manager to theirs.
export const announcements = pgTable('announcements', {
  id: uuid('id').primaryKey().defaultRandom(),
  branchId: uuid('branch_id').references(() => branches.id),
  title: text('title').notNull(),
  body: text('body').notNull(),
  pinned: boolean('pinned').notNull().default(false),
  endsOn: date('ends_on'),
  createdBy: uuid('created_by').references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  deletedBy: uuid('deleted_by').references(() => users.id),
},
  (t) => [index('announcements_branch_idx').on(t.branchId, t.createdAt)])

// Master classes (migration 0178): a special class for the students a filter picks (branches, courses, trainers;
// empty = every one). They see it in their portal and press "I'm interested" (a seat); the invitation goes on WhatsApp.
export const masterClasses = pgTable('master_classes', {
  id: uuid('id').primaryKey().defaultRandom(),
  branchId: uuid('branch_id').references(() => branches.id), // who made it: null = head office
  title: text('title').notNull(),
  instructor: text('instructor').notNull(),
  about: text('about'),
  startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
  durationMin: integer('duration_min').notNull().default(60),
  mode: text('mode').$type<'online' | 'offline' | 'hybrid'>().notNull().default('online'),
  venue: text('venue'),
  link: text('link'),
  seats: integer('seats'),
  branchIds: uuid('branch_ids').array().notNull().default(sql`'{}'`),
  courseIds: uuid('course_ids').array().notNull().default(sql`'{}'`),
  trainerIds: uuid('trainer_ids').array().notNull().default(sql`'{}'`),
  statuses: text('statuses').array().notNull().default(sql`'{active,on_hold}'`),
  isOpen: boolean('is_open').notNull().default(true),
  sentAt: timestamp('sent_at', { withTimezone: true }),
  sentCount: integer('sent_count').notNull().default(0),
  createdBy: uuid('created_by').references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  deletedBy: uuid('deleted_by').references(() => users.id),
},
  (t) => [index('master_classes_starts_idx').on(t.startsAt), index('master_classes_branch_idx').on(t.branchId, t.startsAt)])

export const masterClassSeats = pgTable('master_class_seats', {
  id: uuid('id').primaryKey().defaultRandom(),
  masterClassId: uuid('master_class_id').notNull().references(() => masterClasses.id, { onDelete: 'cascade' }),
  branchId: uuid('branch_id').notNull().references(() => branches.id),
  personId: uuid('person_id').notNull().references(() => persons.id),
  registrationId: uuid('registration_id').notNull().references(() => registrations.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
},
  (t) => [uniqueIndex('master_class_seats_uq').on(t.masterClassId, t.personId), index('master_class_seats_branch_idx').on(t.branchId), index('master_class_seats_person_idx').on(t.personId)])
