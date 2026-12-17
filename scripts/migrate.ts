import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { db, pool } from '../lib/db/client'
import { rlsOnce } from './rls-once.mjs'

async function main() {
await migrate(db, { migrationsFolder: './lib/db/migrations' })
const rules = await rlsOnce(pool)
if (rules.left.length) throw new Error(`row security: ${rules.left.join('; ')}`)
console.log('migrations applied')
await pool.end()

}

main().catch((e) => { console.error(e); process.exit(1) })
