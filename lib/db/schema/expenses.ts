import { sql } from 'drizzle-orm'
import { bigint, boolean, customType, date, index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { branches, lookups, users } from './core'

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' })

// Expense categories: one list for every branch, kept by head office (Expenses → Categories). Names unique ignoring case.
export const expenseCategories = pgTable('expense_categories', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  sortOrder: integer('sort_order').notNull().default(0),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex('expense_categories_name_uq').on(sql`lower(name)`)])

// Money going out of a branch (migration 0110). Collections minus expenses = net profit (dashboard, Collections, Graphs).
export const expenses = pgTable('expenses', {
  id: uuid('id').primaryKey().defaultRandom(),
  branchId: uuid('branch_id').references(() => branches.id), // none: head office's own
  categoryId: uuid('category_id').notNull().references(() => expenseCategories.id),
  amount: bigint('amount', { mode: 'number' }).notNull(), // paise, > 0
  spentOn: date('spent_on').notNull(),
  paidTo: text('paid_to'),
  modeId: uuid('mode_id').references(() => lookups.id), // a payment mode (cash, UPI…)
  otherLabel: text('other_label'), // the "Other" category: what it was (migration 0111)
  remark: text('remark').notNull(),
  createdBy: uuid('created_by').references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by').references(() => users.id),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('expenses_branch_day_idx').on(t.branchId, t.spentOn), index('expenses_day_idx').on(t.spentOn)])

// The proof of an expense (bill, receipt, invoice): kept in the database like registration documents, so backups cover it.
export const expenseFiles = pgTable('expense_files', {
  id: uuid('id').primaryKey().defaultRandom(),
  expenseId: uuid('expense_id').notNull().references(() => expenses.id, { onDelete: 'cascade' }),
  branchId: uuid('branch_id').references(() => branches.id),
  fileName: text('file_name').notNull(),
  mime: text('mime').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  sha256: text('sha256').notNull(),
  data: bytea('data').notNull(),
  uploadedBy: uuid('uploaded_by').references(() => users.id),
  uploadedAt: timestamp('uploaded_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('expense_files_expense_idx').on(t.expenseId)])

// Monthly budget per category (migration 0112): a branch's (none: head office's own) standing amount for every month.
export const expenseBudgets = pgTable('expense_budgets', {
  id: uuid('id').primaryKey().defaultRandom(),
  branchId: uuid('branch_id').references(() => branches.id, { onDelete: 'cascade' }),
  categoryId: uuid('category_id').notNull().references(() => expenseCategories.id),
  amount: bigint('amount', { mode: 'number' }).notNull(), // paise a month
  updatedBy: uuid('updated_by').references(() => users.id),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex('expense_budgets_uq').on(sql`coalesce(branch_id, '00000000-0000-0000-0000-000000000000'::uuid)`, t.categoryId)])
