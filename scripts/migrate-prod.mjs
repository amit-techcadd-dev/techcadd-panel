// Runs pending Drizzle migrations at container start. Plain JS so the runtime image needs no TypeScript tooling.
import pg from 'pg'
import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'

const url = process.env.DATABASE_OWNER_URL || process.env.DATABASE_URL // the tables' owner when the app has its own login
if (!url) {
  console.error('[migrate] DATABASE_URL is not set')
  process.exit(1)
}

const pool = new pg.Pool({ connectionString: url, max: 1 })
try {
  await migrate(drizzle(pool), { migrationsFolder: './lib/db/migrations' })
  console.log('[migrate] database is up to date')
} catch (e) {
  console.error('[migrate] FAILED:', e)
  process.exitCode = 1
} finally {
  await pool.end()
}
