// Many people at once: what pnpm perf:pages (one quiet click at a time) does not show. Reads only. Local database only.
//   BASE_URL=http://localhost:3300 pnpm perf:load [people at once = 10] [seconds = 15]
// Each "person" opens the everyday pages one after the other without a pause (a real one reads in between: 10 here are
// like 100 or more at their desks).
import pg from 'pg'
import { signSession } from '../lib/auth/session'

const url = process.env.DATABASE_URL ?? '', BASE = process.env.BASE_URL ?? 'http://localhost:3300'
if (!/@(127\.0\.0\.1|localhost)[:/]/.test(url) || !/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(BASE + '/')) throw new Error('perf-load is for a private local database and server only')
const PEOPLE = Number(process.argv[2] ?? 10), SECONDS = Number(process.argv[3] ?? 15)
const PAGES = ['/dashboard', '/enquiries', '/leads', '/calls', '/registrations', '/students', '/fees', '/batches', '/calendar', '/certificate-requests', '/my-leads']
const ROLES = ['branch_manager', 'counselor', 'super_admin', 'accountant', 'telecaller', 'academic_manager']

async function main() {
  const c = new pg.Client({ connectionString: url }); await c.connect()
  const branch = (await c.query('select branch_id id from registrations group by 1 order by count(*) desc limit 1')).rows[0].id as string
  const who: { role: string; cookie: string }[] = []
  for (const role of ROLES) {
    const u = (await c.query(`select u.* from users u join user_roles ur on ur.user_id = u.id where ur.role = $1 and u.is_active and u.deleted_at is null and not u.must_change_password
      order by (u.branch_id = $2) desc nulls last, u.created_at limit 1`, [role, branch])).rows[0]
    if (!u) continue
    const t = await signSession({ pwv: u.password_changed_at.getTime(), userId: u.id, name: u.name, email: u.email, roles: [role as never], role: role as never, branchId: u.branch_id, branchName: null })
    who.push({ role, cookie: `tc_session=${t}${role === 'super_admin' ? `; tc_branch=${branch}` : ''}` })
  }
  await c.end()
  const get = async (path: string, cookie: string) => { const s = performance.now(); const r = await fetch(BASE + path, { headers: { cookie }, redirect: 'manual' }); const b = await r.text(); return { ms: performance.now() - s, ok: r.status === 200 && !b.includes('NEXT_REDIRECT'), bad: r.status >= 500 || /"digest":"\d+"/.test(b) } }
  for (const p of PAGES) for (const w of who) await get(p, w.cookie) // warm the code up
  const took: Record<string, number[]> = {}; let errors = 0
  const until = Date.now() + SECONDS * 1000
  await Promise.all(Array.from({ length: PEOPLE }, async (_, i) => {
    const w = who[i % who.length]
    for (let k = i * 3; Date.now() < until; k++) { const p = PAGES[k % PAGES.length], r = await get(p, w.cookie); if (r.bad) errors++; if (r.ok) (took[p] ??= []).push(r.ms) }
  }))
  const at = (a: number[], q: number) => Math.round(a.sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * q))])
  const all = Object.values(took).flat()
  console.log(`${PEOPLE} at once, ${SECONDS} s: ${all.length} pages (${Math.round(all.length / SECONDS)} a second), half within ${at(all, 0.5)} ms, 95% within ${at(all, 0.95)} ms, slowest ${at(all, 1)} ms, ${errors} errors`)
  for (const [p, a] of Object.entries(took).sort((x, y) => at(y[1], 0.5) - at(x[1], 0.5))) console.log(`${String(at(a, 0.5)).padStart(6)} ms  95% ${String(at(a, 0.95)).padStart(5)}  ${p}`)
}
main().catch((e) => { console.error(e); process.exit(1) })
