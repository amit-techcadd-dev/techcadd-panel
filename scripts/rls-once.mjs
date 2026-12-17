// Row security asks "who is this" (role, branch, person, ticks) once per query instead of once per row.
//
// A rule written app_branch() calls the function for every row it checks: counting 120,000 log lines took a branch
// manager 0.2 s, twice what head office waited. Written (SELECT app_branch()) PostgreSQL works it out once per query.
// This puts those brackets on every rule that lacks them, from the text the database holds now; the rules themselves do
// not change (each is read back, the brackets taken out again and compared with the original).
//
// Run after the migrations (scripts/migrate-prod.mjs, scripts/migrate.ts), not as one of them: a migration is a single
// transaction, and one that locks every table meets people's queries the other way round: a deadlock, and a deploy that
// fails. Here each table has its own short transaction, waits at most 0.4 s (PostgreSQL looks for a
// deadlock after 1 s, and might end a person's query instead) and is tried again. Safe to repeat (a
// rule that has its brackets is left alone) and never stops a start: what is not done stays correct, only slower.

// one value, the same for every row, not already behind a SELECT
const FLAT = /(?<!SELECT )(app_(?:is_super|branch|role|user|person|own_only|batch_online|sees_core|can_teach|is_branch_manager|is_task_manager)\(\)|app_has_perm\('[a-z0-9_:]+'::text\))/g
const MODES = /(?<!SELECT )(app_class_modes\(\))/g
const BRANCHES = /(?<!SELECT )(app_online_branches\(\))/g
const wrap = (s) => s && s.replace(FLAT, '(SELECT $1)').replace(MODES, '((SELECT $1)::text[])').replace(BRANCHES, '((SELECT $1)::uuid[])')
const plain = (s) => s && s.replace(/\(\s*SELECT (app_[a-z_]+\([^()]*\)) AS app_[a-z_]+\)(::text\[\]|::uuid\[\])?/g, '$1').replace(/[()\s]/g, '')
const q = (name) => `"${name.replace(/"/g, '""')}"`
const BUSY = ['55P03', '40P01'] // lock not available in time, deadlock
const pause = (ms) => new Promise((r) => setTimeout(r, ms))
const LIST = "select tablename as t, policyname as p, qual as u, with_check as w from pg_policies where schemaname = 'public' order by 1, 2"

/** Returns how many rules were changed and the tables that were not done. `pool`: the tables' owner. */
export async function rlsOnce(pool, tries = 60) {
  const tables = new Map()
  for (const r of (await pool.query(LIST)).rows) {
    const to = { ...r, u2: wrap(r.u), w2: wrap(r.w) }
    if (to.u2 !== r.u || to.w2 !== r.w) tables.set(r.t, [...(tables.get(r.t) ?? []), to])
  }
  let changed = 0
  const left = []
  for (const [table, rules] of tables) {
    for (let i = 1; ; i++) {
      const c = await pool.connect()
      try {
        await c.query("begin; set local lock_timeout = '400ms'")
        for (const r of rules) await c.query(`alter policy ${q(r.p)} on public.${q(table)}${r.u2 ? ` using (${r.u2})` : ''}${r.w2 ? ` with check (${r.w2})` : ''}`)
        const now = new Map((await c.query("select policyname as p, qual as u, with_check as w from pg_policies where schemaname = 'public' and tablename = $1", [table])).rows.map((r) => [r.p, r]))
        for (const r of rules) if (plain(now.get(r.p)?.u) !== plain(r.u) || plain(now.get(r.p)?.w) !== plain(r.w)) throw new Error(`rule ${r.p} would change`)
        await c.query('commit')
        changed += rules.length
        break
      } catch (e) {
        await c.query('rollback').catch(() => {})
        if (BUSY.includes(e.code) && i < tries) { await pause(200 + Math.random() * 400); continue }
        left.push(`${table}: ${e.message}`)
        break
      } finally { c.release() }
    }
  }
  return { changed, left }
}
