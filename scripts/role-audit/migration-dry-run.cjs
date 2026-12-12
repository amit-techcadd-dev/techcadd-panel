// Runs a migration file inside a transaction that is rolled back, after dropping the policies it creates (so a file
// already applied by hand can be checked as the server will run it). Local database only.
const pg = require('pg'); const fs = require('fs')
;(async () => {
  if (!/127.0.0.1|localhost/.test(process.env.DATABASE_URL ?? '')) throw new Error('local database only')
  const text = fs.readFileSync(process.argv[2], 'utf8')
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL }); await c.connect()
  await c.query('begin')
  try {
    for (const m of text.matchAll(/CREATE POLICY (\w+) ON (\w+)/g)) await c.query(`DROP POLICY IF EXISTS ${m[1]} ON ${m[2]}`)
    for (const st of text.split('--> statement-breakpoint').map((x) => x.trim()).filter(Boolean)) await c.query(st)
    console.log('migration runs cleanly')
  } finally { await c.query('rollback'); await c.end() }
})().catch((e) => { console.error('FAILED:', String(e)); process.exit(1) })
