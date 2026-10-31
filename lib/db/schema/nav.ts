import { index, integer, jsonb, pgTable, timestamp, uuid } from 'drizzle-orm/pg-core'
import { users } from './core'

// Each person's own sidebar (migration 0111): groups, order, hidden pages. Read and written only by that person.
export const userNavLayouts = pgTable('user_nav_layouts', {
  userId: uuid('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  layout: jsonb('layout').notNull().$type<{ groups: { title: string; items: string[] }[]; hidden: string[] }>(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

// Compare: the comparison charts each person builds (migration 0112). Read and written only by that person.
export const userCompareCharts = pgTable('user_compare_charts', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  spec: jsonb('spec').notNull(),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('user_compare_charts_user_idx').on(t.userId, t.sortOrder)])
