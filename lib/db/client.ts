import { drizzle } from 'drizzle-orm/node-postgres'
import { Pool } from 'pg'
import * as schema from './schema'

const globalForDb = globalThis as unknown as { pgPool?: Pool }

export const pool =
  globalForDb.pgPool ??
  // Every session runs in India time, so current_date / now()::date in SQL is the date in India (not UTC, which is a
  // day behind from 00:00 to 05:30). Timestamps are stored as absolute instants either way.
  new Pool({ connectionString: process.env.DATABASE_URL, max: 10, options: '-c timezone=Asia/Kolkata' })

if (process.env.NODE_ENV !== 'production') globalForDb.pgPool = pool

export const db = drizzle(pool, { schema })
export type Db = typeof db
