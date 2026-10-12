import { boolean, date, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { branches, users } from './core'
import { persons } from './admissions'
import { registrations } from './registrations'

// Student help: a student raises a ticket from the portal, the branch answers in its thread.
// status: open (waiting for the branch) -> answered (waiting for the student) -> closed
export const supportTickets = pgTable('support_tickets', {
  id: uuid('id').primaryKey().defaultRandom(),
  ticketNo: text('ticket_no').notNull(), // TKT-00001, set by the database
  branchId: uuid('branch_id').notNull().references(() => branches.id),
  registrationId: uuid('registration_id').references(() => registrations.id),
  personId: uuid('person_id').notNull().references(() => persons.id),
  createdBy: uuid('created_by').references(() => users.id),
  category: text('category').notNull(), // fees | course | attendance | certificate | id_card | login | other
  subject: text('subject').notNull(),
  status: text('status').notNull().default('open'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  closedAt: timestamp('closed_at', { withTimezone: true }),
})

export const supportMessages = pgTable('support_messages', {
  id: uuid('id').primaryKey().defaultRandom(),
  ticketId: uuid('ticket_id').notNull().references(() => supportTickets.id, { onDelete: 'cascade' }),
  branchId: uuid('branch_id').notNull().references(() => branches.id),
  authorId: uuid('author_id').references(() => users.id),
  fromStaff: boolean('from_staff').notNull().default(false),
  body: text('body').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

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
})
