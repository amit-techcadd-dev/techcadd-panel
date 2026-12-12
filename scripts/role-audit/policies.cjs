// Prints every row-security policy that names a role key instead of a permission tick (a custom role would miss it),
// and the policies of the tables given as arguments.
const pg = require('pg')
;(async () => {
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL }); await c.connect()
  const r = await c.query(`select c.relname t, p.polname n, p.polcmd cmd, coalesce(pg_get_expr(p.polqual, p.polrelid), '') || ' ' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '') q
    from pg_policy p join pg_class c on c.oid = p.polrelid order by 1, 2`)
  const skip = new Set(['student', 'super_admin', 'system', 'b2b_partner', 'campus_contact', 'attendance_kiosk'])
  const want = new Set(process.argv.slice(2))
  let n = 0
  for (const x of r.rows) {
    const q = x.q.replace(/\s+/g, ' ')
    const roles = [...q.matchAll(/'([a-z_]+)'::text/g)].map((m) => m[1]).filter((k) => !skip.has(k) && !k.includes(':'))
    const named = /app_role\(\)/.test(q) && roles.length
    if (named) { n++; console.log(`ROLE-NAMED ${x.t}.${x.n} (${x.cmd}): ${roles.join(', ')}`) }
    if (want.has(x.t)) console.log(`${x.t}.${x.n} (${x.cmd}): ${q.slice(0, 900)}`)
  }
  console.log(`${r.rows.length} policies, ${n} name a role`)
  await c.end()
})().catch((e) => { console.error(e); process.exit(1) })
