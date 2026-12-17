// Runs pending Drizzle migrations at container start. Plain JS so the runtime image needs no TypeScript tooling.
import pg from 'pg'
import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { rlsOnce } from './rls-once.mjs'

const url = process.env.DATABASE_OWNER_URL || process.env.DATABASE_URL // the tables' owner when the app has its own login
if (!url) {
  console.error('[migrate] DATABASE_URL is not set')
  process.exit(1)
}

// The old version keeps serving people while this runs. A lock their queries hold is waited for 0.4 s only (all
// who come after would wait behind it, and after 1 s PostgreSQL might end one of them as a deadlock); then everything is rolled back and tried again, as after a deadlock.
const pool = new pg.Pool({ connectionString: url, max: 1, options: '-c lock_timeout=400' })
const TRIES = 60
const codeOf = (e) => e?.code ?? e?.cause?.code
try {
  for (let i = 1; ; i++) {
    try { await migrate(drizzle(pool), { migrationsFolder: './lib/db/migrations' }); break } catch (e) {
      if (!['55P03', '40P01'].includes(codeOf(e)) || i >= TRIES) throw e
      console.log(`[migrate] the database is busy (${e?.cause?.message ?? e.message.slice(0, 80)}), trying again (${i})`)
      await new Promise((r) => setTimeout(r, 500 + Math.random() * 1000))
    }
  }
  console.log('[migrate] database is up to date')
  // speed only: never a reason not to start
  const r = await rlsOnce(pool).catch((e) => ({ changed: 0, left: [e.message] }))
  if (r.changed) console.log(`[migrate] row security: ${r.changed} rules now ask once per query`)
  if (r.left.length) console.warn('[migrate] row security left as it was (tried again at the next start):', r.left.join('; '))
} catch (e) {
  console.error('[migrate] FAILED:', e)
  process.exitCode = 1
} finally {
  await pool.end()
}
