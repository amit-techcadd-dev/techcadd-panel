// Runs the SQL given as the argument on the local database (role-audit helper).
const pg = require('pg')
;(async () => {
  if (!/127.0.0.1|localhost/.test(process.env.DATABASE_URL ?? '')) throw new Error('local database only')
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL }); await c.connect()
  const r = await c.query(process.argv[2]); console.log(r.rows ?? r.command)
  await c.end()
})().catch((e) => { console.error(String(e)); process.exit(1) })
