import { jsonb, pgTable, timestamp, uuid } from 'drizzle-orm/pg-core'
import { users } from './core'

// Each person's own sidebar (migration 0111): groups, order, hidden pages. Read and written only by that person.
export const userNavLayouts = pgTable('user_nav_layouts', {
  userId: uuid('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  layout: jsonb('layout').notNull().$type<{ groups: { title: string; items: string[] }[]; hidden: string[] }>(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})
