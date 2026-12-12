// Every panel page, opened by a made-up role holding (a) only the tick(s) that put the page in the menu, and (b) every
// tick of that page's area: the page's server code must load without an error or a redirect, and (b) must not get an
// empty list where head office (working in the same branch) sees rows. Runs the pages' server code in Node, outside
// Next (register.mjs: the session cookie, client components stubbed). LOCAL DATABASE ONLY, demo branch (db:seed:demo).
//   pnpm test:role-pages                 every page
//   pnpm test:role-pages "Web Leads,Leads"   some pages
// Helpers here: policies.cjs (row rules naming a role), super-only.cjs (tables only head office may write),
// migration-dry-run.cjs (a migration file run and rolled back), sql.cjs (one statement on the local database).
import pg from 'pg'
import { readdirSync, existsSync } from 'fs'
import { join } from 'path'
import { pathToFileURL } from 'url'
const P = join(import.meta.dirname, '..', '..')
const imp = (f: string) => import(pathToFileURL(join(P, f)).href)

/** The lists a page hands to its screen: every array in the returned element's props (a few levels deep), by path. */
function sizes(el: any, path = '', out: Record<string, number> = {}, depth = 0): Record<string, number> {
  if (!el || depth > 5 || typeof el !== 'object') return out
  if (Array.isArray(el)) { if (path && !el.some((x) => x && typeof x === 'object' && '$$typeof' in x)) out[path] = el.length; return out }
  if ('$$typeof' in el) return sizes(el.props, path, out, depth + 1)
  for (const [k, v] of Object.entries(el)) if (k !== 'children' && k !== 'catalogs' && k !== 'branches') sizes(v, path ? `${path}.${k}` : k, out, depth + 1)
  return out
}

async function main() {
  const { MODULES } = await imp('lib/panel/modules.ts')
  const { ALL_PERMS, withRequired } = await imp('lib/auth/permissions.ts')
  const { signSession } = await imp('lib/auth/session.ts')
  const only = process.argv[2] ? new Set(process.argv[2].split(',')) : null
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL }); await c.connect()
  if (!/127.0.0.1|localhost/.test(process.env.DATABASE_URL ?? '')) throw new Error('local only')
  const [br] = (await c.query(`select id, name from branches where code = 'DEMO'`)).rows
  if (!br) throw new Error('no DEMO branch')

  // where each page lives
  const pageFile = (path: string) => {
    for (const g of readdirSync(join(P, 'app')).filter((d) => d.startsWith('('))) {
      const f = join('app', g, ...path.split('/').filter(Boolean), 'page.tsx')
      if (existsSync(join(P, f))) return f
    }
    return null
  }
  const okFor = (perms: string[]) => (a: string, r: string) => perms.includes(`${r}:${a}`)
  const cases: { mod: string; path: string; label: string; perms: string[] }[] = []
  for (const m of MODULES) {
    if (only && !only.has(m.key)) continue
    if (m.allowed(okFor([]))) continue // every staff member: tested by the full-area case of others
    if (m.headOffice) continue // head office's own pages: in no one else's menu
    let singles = (ALL_PERMS as string[]).filter((t) => m.allowed(okFor([t])))
    let sets: string[][] = singles.map((t) => [t])
    if (!sets.length) { // needs two ticks
      const pairs: string[][] = []
      for (let i = 0; i < ALL_PERMS.length && pairs.length < 4; i++) for (let j = i + 1; j < ALL_PERMS.length && pairs.length < 4; j++) if (m.allowed(okFor([ALL_PERMS[i], ALL_PERMS[j]]))) pairs.push([ALL_PERMS[i], ALL_PERMS[j]])
      sets = pairs
    }
    // as Roles & Permissions saves them: a tick brings the ticks it needs
    for (const s of sets) cases.push({ mod: m.key, path: m.path, label: `only ${s.join(' + ')}`, perms: withRequired(s) })
    const areas = new Set(sets.flat().map((t) => t.split(':')[0]))
    const full = (ALL_PERMS as string[]).filter((t) => areas.has(t.split(':')[0]))
    cases.push({ mod: m.key, path: m.path, label: `all of ${[...areas].join(', ')}`, perms: withRequired(full) })
  }

  // head office, working in the demo branch: what each page's lists hold
  const superSizes = new Map<string, Record<string, number>>()
  {
    const [su] = (await c.query(`select u.id, u.email, u.password_changed_at from users u join user_roles ur on ur.user_id = u.id where ur.role = 'super_admin' and u.is_active and u.deleted_at is null order by u.created_at limit 1`)).rows
    const token = await signSession({ userId: su.id, name: 'Head office', email: su.email, roles: ['super_admin'], role: 'super_admin', branchId: null, branchName: null, pwv: new Date(su.password_changed_at).getTime() })
    ;(globalThis as any).__ck = { tc_session: token, tc_branch: br.id }
    for (const path of new Set(cases.map((x) => x.path))) {
      const file = pageFile(path)
      if (!file) continue
      try { superSizes.set(path, sizes(await (await imp(file)).default({ searchParams: Promise.resolve({}), params: Promise.resolve({}) }))) } catch (e: any) { console.log(`(head office could not open ${path}: ${String(e?.digest ?? e?.message).slice(0, 80)})`) }
    }
  }

  const made: { role: string; user: string }[] = []
  const results: { mod: string; label: string; ok: boolean; why: string }[] = []
  try {
    let n = 0
    for (const cs of cases) {
      const file = pageFile(cs.path)
      if (!file) { results.push({ mod: cs.mod, label: cs.label, ok: false, why: `no page file for ${cs.path}` }); continue }
      const key = `zz_audit_${n++}`
      await c.query(`insert into roles (key, name, kind, permissions) values ($1, $2, 'staff', $3) on conflict (key) do update set permissions = excluded.permissions`, [key, `Audit ${key}`, cs.perms])
      const email = `${key}@audit.test`
      let [u] = (await c.query(`update users set is_active = true, deleted_at = null, branch_id = $1, must_change_password = false where lower(email) = $2 and not is_student returning id, password_changed_at`, [br.id, email])).rows
      if (!u) [u] = (await c.query(`insert into users (branch_id, name, email, password_hash, must_change_password, is_active, last_login_at, is_student)
        values ($1, $2, $3, 'x', false, true, now(), false) returning id, password_changed_at`, [br.id, `Audit ${cs.mod}`, email])).rows
      await c.query('delete from user_roles where user_id = $1', [u.id])
      await c.query('insert into user_roles (user_id, role) values ($1, $2)', [u.id, key])
      made.push({ role: key, user: u.id })
      const token = await signSession({ userId: u.id, name: `Audit ${cs.mod}`, email, roles: [key], role: key, branchId: br.id, branchName: br.name, pwv: new Date(u.password_changed_at).getTime() })
      ;(globalThis as any).__ck = { tc_session: token }
      let ok = true, why = ''
      try {
        const mod = await imp(file)
        const got = sizes(await mod.default({ searchParams: Promise.resolve({}), params: Promise.resolve({}) }))
        const base = superSizes.get(cs.path)
        if (process.env.SIZES) console.log("   ", cs.path, JSON.stringify(base), JSON.stringify(got))
        // a list head office sees rows in, that this role (holding every tick of the area) gets empty
        if (base && cs.label.startsWith('all of')) {
          // expected to differ: My Leads lists the person's own leads; Users & Staff's HR columns come with the Staff ticks;
          // Lead Distribution's progress is every branch's for head office, the branch's for anyone else
          const own = new Set(['/my-leads|props.rows', '/users|props.hr', '/lead-distribution|props.progress'])
          const empty = Object.entries(base).filter(([k, n]) => n > 0 && got[k] === 0 && !own.has(`${cs.path}|${k}`)).map(([k, n]) => `${k} (${n}→0)`)
          if (empty.length) { ok = false; why = `empty: ${empty.join(', ')}` }
        }
      } catch (e: any) {
        const d = String(e?.digest ?? '')
        if (d.startsWith('NEXT_REDIRECT')) { ok = false; why = `redirect ${d.split(';')[2]}` }
        else { if (process.env.STACK) console.log(e?.stack); ok = false; why = String(e?.message ?? e).split('\n')[0].slice(0, 200) + (e?.cause ? ` | ${String(e.cause).slice(0, 120)}` : '') }
      }
      results.push({ mod: cs.mod, label: cs.label, ok, why })
      console.log(`${ok ? 'PASS' : 'FAIL'}  ${cs.mod} · ${cs.label}${why ? '  → ' + why : ''}`)
    }
  } finally {
    for (const m of made) { await c.query('delete from user_roles where user_id = $1', [m.user]); await c.query('update users set is_active = false where id = $1', [m.user]) }
    for (const m of made) await c.query('delete from roles where key = $1', [m.role]).catch(() => {})
    await c.end()
  }
  const bad = results.filter((r) => !r.ok)
  console.log(`\n${results.length - bad.length} of ${results.length} pass`)
  process.exit(0)
}
main().catch((e) => { console.error(e); process.exit(1) })
