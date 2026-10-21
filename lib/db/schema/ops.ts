import { boolean, index, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { users } from './core'

// One row per scheduled-job run (reminders, reconciliation, ...). System-level: no branch, super admin only.
// A failed run or a reconciliation mismatch shows as an alert on the super admin's dashboard.
export const jobRuns = pgTable(
  'job_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    job: text('job').notNull(),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    ok: boolean('ok'),
    summary: jsonb('summary').$type<Record<string, unknown>>(),
    error: text('error'),
  },
  (t) => [index('job_runs_job_idx').on(t.job, t.startedAt)],
)

// The Recycle Bin's copies of records removed outright (modules/ops/archive.ts): the rows as they were, for 30 days.
export const recycleArchive = pgTable(
  'recycle_archive',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    kind: text('kind').notNull(),
    entityId: uuid('entity_id').notNull(),
    branchId: uuid('branch_id'),
    title: text('title').notNull(),
    detail: text('detail'),
    rows: jsonb('rows').notNull(),
    deletedBy: uuid('deleted_by').references(() => users.id),
    deletedAt: timestamp('deleted_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('recycle_archive_deleted_idx').on(t.deletedAt), index('recycle_archive_by_idx').on(t.deletedBy, t.deletedAt)],
)
