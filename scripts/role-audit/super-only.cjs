// Tables whose write rules (insert / update / delete) let only head office (or the system) through: any panel tick a
// branch role can hold that writes there would fail in the database.
const pg = require('pg')
;(async () => {
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL }); await c.connect()
  const r = await c.query(`select c.relname t, p.polname n, p.polcmd cmd, p.polpermissive perm,
      coalesce(pg_get_expr(p.polqual, p.polrelid), '') qual, coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '') chk
    from pg_policy p join pg_class c on c.oid = p.polrelid where c.relrowsecurity order by 1, 2`)
  const by = new Map()
  for (const x of r.rows) { if (!by.has(x.t)) by.set(x.t, []); by.get(x.t).push(x) }
  const superOnly = (e) => !e.trim() || /^\(?app_is_super\(\)\)?$/.test(e.trim()) || /^\(?\(?app_is_super\(\)\)? OR \(?app_role\(\) = 'system'::text\)?\)?$/.test(e.trim())
  for (const [t, ps] of by) {
    for (const [cmd, label] of [['a', 'insert'], ['w', 'update'], ['d', 'delete']]) {
      const ok = ps.filter((p) => p.perm && (p.cmd === cmd || p.cmd === '*'))
      if (!ok.length) continue
      const exprs = ok.map((p) => (cmd === 'a' ? p.chk || p.qual : p.qual))
      if (exprs.every(superOnly)) console.log(`${t}: ${label} head office only (${ok.map((p) => p.n).join(', ')})`)
    }
  }
  await c.end()
})().catch((e) => { console.error(e); process.exit(1) })
