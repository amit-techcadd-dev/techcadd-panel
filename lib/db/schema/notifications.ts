import { index, jsonb, pgEnum, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { branches } from './core'
import { persons } from './admissions'
import { registrations } from './registrations'

export const channelEnum = pgEnum('notification_channel', ['whatsapp', 'sms', 'email'])
export const notificationStatusEnum = pgEnum('notification_status', ['queued', 'sent', 'failed', 'skipped'])

// Outbox: every message is written here first (with a dedupe key), then delivered by a provider adapter.
export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    branchId: uuid('branch_id').notNull().references(() => branches.id),
    personId: uuid('person_id').references(() => persons.id),
    registrationId: uuid('registration_id').references(() => registrations.id),
    channel: channelEnum('channel').notNull(),
    template: text('template').notNull(), // e.g. fee_due_soon, fee_overdue
    toAddress: text('to_address').notNull(),
    body: text('body').notNull(),
    subject: text('subject'), // its own subject (e-mail), when it has one; otherwise the template's usual one
    html: text('html'), // its own HTML body, when it has one (e.g. a birthday wish); otherwise made from the text
    params: jsonb('params').$type<string[]>(), // WhatsApp: the template's parameters, in order (lib/notify/whatsapp.ts)
    dedupeKey: text('dedupe_key').notNull().unique(), // "fee:<installmentId>:<stage>:<channel>" - same event never queues twice
    status: notificationStatusEnum('status').notNull().default('queued'),
    providerRef: text('provider_ref'),
    error: text('error'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    sentAt: timestamp('sent_at', { withTimezone: true }),
  },
  (t) => [index('notifications_status_idx').on(t.status, t.createdAt), index('notifications_branch_idx').on(t.branchId, t.createdAt), index('notifications_registration_idx').on(t.registrationId), index('notifications_person_idx').on(t.personId)],
)
