// Times every panel page (and the app's read APIs with API=1) for several real logins against a running production
// server, and lists the slow ones. Reads only. Local database only.
//   BASE_URL=http://localhost:3300 pnpm perf:pages [runs] [only,these,roles] [/path-part]
// BUDGET (default 200): the milliseconds a median may take; more than that is reported, and the exit code is 1.
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import pg from 'pg'
import { signSession } from '../lib/auth/session'

const url = process.env.DATABASE_URL ?? ''
if (!/@(127\.0\.0\.1|localhost)[:/]/.test(url)) throw new Error('perf-pages is for a private local database only')
const BASE = process.env.BASE_URL ?? 'http://localhost:3300'
if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(BASE + '/')) throw new Error('perf-pages is for a local server only')
const RUNS = Number(process.argv[2] ?? 5), BUDGET = Number(process.env.BUDGET ?? 200)
const ROLES = (process.argv[3] || 'super_admin,super_admin:all,branch_manager,counselor,telecaller,accountant,trainer').split(',')
const ONLY = process.argv[4] ?? ''

const files = (dir: string, name: string): string[] => readdirSync(dir, { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? files(join(dir, e.name), name) : e.name === name ? [join(dir, e.name)] : []))

async function main() {
  const c = new pg.Client({ connectionString: url }); await c.connect()
  const one = async (q: string, p: unknown[] = []) => (await c.query(q, p)).rows[0] as Record<string, any> | undefined
  const branch = (await one('select branch_id id from registrations group by 1 order by count(*) desc limit 1'))!.id as string
  // one real record for each page about a single thing
  const idOf: [RegExp, string][] = [
    [/\/fees\/\[id\]/, `select id from registrations where branch_id = '${branch}' order by created_at desc limit 1`],
    [/\/users\/\[id\]/, `select id from users where branch_id = '${branch}' and deleted_at is null limit 1`],
    [/\/weekly-reports\/\[userId\]/, `select user_id id from hr_employees where branch_id = '${branch}' limit 1`],
    [/\/events\/\[id\]/, 'select id from events limit 1'],
    [/\/lead-cycle\/\[id\]/, `select id from enquiries where branch_id = '${branch}' limit 1`],
    [/\/lead-categories\/\[id\]/, 'select id from lead_categories limit 1'],
    [/\/certificate-designs\/\[id\]/, 'select id from certificate_designs limit 1'],
    [/\/college\/\[id\]/, 'select id from campus_colleges limit 1'],
  ]
  const paths: string[] = []
  for (const f of files('app/(panel)', 'page.tsx').concat(process.env.API ? files('app/api/app/staff', 'route.ts') : [])) {
    let p = f.replace(/\\/g, '/').replace('app/(panel)', '').replace(/^app\//, '/').replace(/\/(page\.tsx|route\.ts)$/, '')
    if (p.includes('[')) {
      const q = idOf.find(([r]) => r.test(p))?.[1]
      const id = q && (await one(q).catch(() => undefined))?.id
      if (!id) continue
      p = p.replace(/\[(id|userId)\]/, id)
      if (p.includes('[')) continue
    }
    if (p.includes(ONLY)) paths.push(p)
  }
  const bad: { who: string; path: string; med: number; max: number; kb: number }[] = []
  let n = 0
  for (const spec of ROLES) {
    const [role, all] = spec.split(':')
    const u = await one(`select u.id, u.name, u.email, u.branch_id, u.password_changed_at p from users u join user_roles ur on ur.user_id = u.id
      where ur.role = $1 and u.is_active and u.deleted_at is null and not u.must_change_password
      order by (u.branch_id = $2) desc nulls last, u.created_at limit 1`, [role, branch])
    if (!u) { console.log(`-- ${spec}: no such login`); continue }
    const tok = await signSession({ pwv: u.p.getTime(), userId: u.id, name: u.name, email: u.email, roles: [role as never], role: role as never, branchId: u.branch_id, branchName: null, app: !!process.env.API })
    const headers: Record<string, string> = process.env.API ? { authorization: `Bearer ${tok}` } : { cookie: `tc_session=${tok}${role === 'super_admin' && !all ? `; tc_branch=${branch}` : ''}` }
    if (process.env.API && role === 'super_admin' && !all) headers['x-branch'] = branch
    const rows: typeof bad = [], errors: string[] = []
    for (const path of paths) {
      const t: number[] = []; let kb = 0, status = 0
      for (let i = 0; i <= RUNS; i++) { // the first one warms the code up and is not counted
        const s = performance.now()
        const r = await fetch(BASE + path, { headers, redirect: 'manual' })
        const body = await r.text()
        if (i) t.push(performance.now() - s)
        kb = body.length / 1024; status = r.status
        if (status !== 200) break
        if (body.includes('NEXT_REDIRECT')) { status = 307; break } // streamed: "not your page, go home" comes with a 200
        if (body.includes('NEXT_HTTP_ERROR') || /"digest":"\d+"/.test(body)) { status = 599; break }
      }
      if (status >= 500) errors.push(`${status} ${path}`)
      if (status !== 200) continue // not this role's page
      t.sort((a, b) => a - b); n++
      rows.push({ who: spec, path, med: Math.round(t[t.length >> 1]), max: Math.round(t[t.length - 1]), kb: Math.round(kb) })
    }
    rows.sort((a, b) => b.med - a.med)
    const slow = rows.filter((r) => r.med > BUDGET)
    bad.push(...slow)
    console.log(`\n-- ${spec}: ${rows.length} pages, ${slow.length} over ${BUDGET} ms${errors.length ? `, ERRORS: ${errors.join('  ')}` : ''}`)
    for (const r of rows.slice(0, Math.max(slow.length, 8))) console.log(`${String(r.med).padStart(6)} ms  max ${String(r.max).padStart(5)}  ${String(r.kb).padStart(5)} KB  ${r.path}`)
    if (errors.length) process.exitCode = 1
  }
  await c.end()
  console.log(`\n${n} page loads timed, ${bad.length} over ${BUDGET} ms`)
  if (bad.length) process.exitCode = 1
}
main().catch((e) => { console.error(e); process.exit(1) })
