// The student app's API (app/api/app) over real HTTP against a running server: sign-in, the token rules (students
// only, no cookie sessions passed off as tokens, signing out and password changes end a token at once), every read,
// a ticket thread, and the file downloads.
//   BASE_URL=http://localhost:3300 pnpm test:app
// LOCAL DATABASE ONLY: it makes (or resets) a portal login for the demo student Riya and one trainer login on the demo
// branch (pnpm db:seed:demo). Start the server with MESSAGES=off SCHEDULER=off.
import { hash } from '@node-rs/argon2'
import pg from 'pg'
import { signSession } from '../lib/auth/session'

const BASE = process.env.BASE_URL ?? 'http://localhost:3300'
const PW = 'App-Check-2026!'
const NEW_PW = 'App-Check-2027!'
const STUDENT_EMAIL = 'riya.demo@techcadd.test'
const STAFF_EMAIL = 'app.trainer@app-check.test'

let failed = 0
const check = (ok: boolean, msg: string, x = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}${!ok && x ? ' - ' + x : ''}`); if (!ok) failed++ }

type Res = { status: number; ok?: boolean; data?: any; error?: string; code?: string; type: string | null; bytes?: number }
async function call(method: string, path: string, opts: { token?: string; json?: unknown; headers?: Record<string, string> } = {}): Promise<Res> {
  const r = await fetch(`${BASE}/api/app${path}`, {
    method, redirect: 'manual',
    headers: { ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}), ...(opts.json !== undefined ? { 'Content-Type': 'application/json' } : {}), ...opts.headers },
    body: opts.json !== undefined ? JSON.stringify(opts.json) : undefined,
  })
  const type = r.headers.get('content-type')
  if (type?.includes('application/json')) return { status: r.status, type, ...(await r.json()) }
  return { status: r.status, type, bytes: (await r.arrayBuffer()).byteLength }
}

async function main() {
  const url = process.env.DATABASE_URL ?? ''
  if (!/127.0.0.1|localhost/.test(url)) throw new Error('app-api-test makes logins: refusing to run against a non-local database')
  const c = new pg.Client({ connectionString: url }); await c.connect()
  try {
    const [branch] = (await c.query<{ id: string }>(`select id from branches where code = 'DEMO'`)).rows
    if (!branch) throw new Error('No demo branch: run pnpm db:seed:demo first')
    const pw = await hash(PW)
    const login = async (email: string, name: string, role: string) => {
      const { rows: [u] } = await c.query<{ id: string }>(
        `insert into users (branch_id, name, email, password_hash, must_change_password, is_active, two_factor_email, is_student)
         values ($1, $2, $3, $4, false, true, false, $5)
         on conflict (email, is_student) do update set password_hash = excluded.password_hash, must_change_password = false, is_active = true, deleted_at = null, two_factor_email = false, branch_id = excluded.branch_id
         returning id`, [branch.id, name, email, pw, role === 'student'])
      await c.query('delete from user_roles where user_id = $1', [u.id])
      await c.query('insert into user_roles (user_id, role) values ($1, $2)', [u.id, role])
      await c.query(`delete from login_locks where key like '%' || $1 || '%'`, [email]) // a lock left by an earlier run
      return u.id
    }
    const studentId = await login(STUDENT_EMAIL, 'Riya Sharma', 'student')
    const res = await c.query(`update persons set user_id = $1 where branch_id = $2 and lower(email) = $3 and (user_id is null or user_id = $1)`, [studentId, branch.id, STUDENT_EMAIL])
    if (!res.rowCount) throw new Error('The demo student has no record or another login: run pnpm db:seed:demo')
    await login(STAFF_EMAIL, 'App Check Trainer', 'trainer')

    // ---- signing in -----------------------------------------------------------------------------------------
    check((await call('POST', '/auth/login', { json: { email: STUDENT_EMAIL, password: 'wrong-password-1' } })).status === 401, 'a wrong password is refused (401)')
    check((await call('POST', '/auth/login', { json: { email: 'not-an-email' } })).status === 400, 'a malformed sign-in is refused (400)')
    const staff = await call('POST', '/auth/login', { json: { email: STAFF_EMAIL, password: PW } })
    check(staff.status === 403 && staff.code === 'not_student', 'staff get no app token (403 not_student)', JSON.stringify(staff))
    const signIn = await call('POST', '/auth/login', { json: { email: STUDENT_EMAIL, password: PW } })
    const token: string = signIn.data?.token
    check(signIn.status === 200 && !!token && signIn.data.mustChangePassword === false && signIn.data.user.email === STUDENT_EMAIL, 'the student signs in and gets a token', JSON.stringify(signIn))
    check(new Date(signIn.data?.expiresAt).getTime() - Date.now() > 29 * 24 * 3600 * 1000, 'the token lasts 30 days')

    // ---- what a token is -------------------------------------------------------------------------------------
    check((await call('GET', '/me')).status === 401, 'no token: 401')
    check((await call('GET', '/me', { token: 'garbage' })).status === 401, 'a forged token: 401')
    const { rows: [p] } = await c.query<{ id: string }>('select id from persons where user_id = $1', [studentId])
    const cookieSession = await signSession({ userId: studentId, name: 'Riya', email: STUDENT_EMAIL, roles: ['student'], role: 'student', branchId: branch.id, branchName: null, personId: p.id, pwv: 0 })
    check((await call('GET', '/me', { token: cookieSession })).status === 401, 'a web (cookie) session is not accepted as an app token')
    const web = await fetch(`${BASE}/dashboard`, { redirect: 'manual', headers: { Authorization: `Bearer ${token}` } })
    check(web.status === 307 || web.status === 302, 'an app token does not open the web panel (sent to sign-in)', String(web.status))

    // ---- reads -------------------------------------------------------------------------------------------------
    const me = await call('GET', '/me', { token })
    check(me.status === 200 && me.data.email === STUDENT_EMAIL && Array.isArray(me.data.pending), 'GET /me', JSON.stringify(me).slice(0, 200))
    const home = await call('GET', '/home', { token })
    check(home.status === 200 && ['fees', 'courses', 'profile', 'announcements', 'tickets', 'notes', 'help', 'ticketCategories', 'helpKinds'].every((k) => k in home.data), 'GET /home has every section', JSON.stringify(home).slice(0, 200))
    for (const path of ['/courses', '/fees', '/announcements', '/notes', '/tickets', '/help']) {
      const r = await call('GET', path, { token })
      check(r.status === 200 && Array.isArray(r.data), `GET ${path}`, JSON.stringify(r).slice(0, 200))
    }
    const fees = home.data.fees as { fee: { registrationId: string }; receipts: { receiptNo: string }[] }[]
    check(fees.length > 0, 'the demo student has an enrolment')
    const regId = fees[0]?.fee.registrationId

    // ---- a ticket thread --------------------------------------------------------------------------------------
    const raised = await call('POST', '/tickets', { token, json: { category: 'course', subject: 'App check ticket', body: 'Raised by scripts/app-api-test.ts', registrationId: regId } })
    const ticketId: string | undefined = raised.data?.id
    check(raised.status === 200 && !!ticketId, 'POST /tickets raises a ticket', JSON.stringify(raised))
    check((await call('POST', '/tickets', { token, json: { category: 'nonsense', subject: 'x', body: 'y' } })).status === 400, 'a bad ticket is refused with the reason (400)')
    if (ticketId) {
      check((await call('POST', `/tickets/${ticketId}/messages`, { token, json: { body: 'A follow-up from the app' } })).status === 200, 'reply in the ticket')
      const msgs = await call('GET', `/tickets/${ticketId}/messages`, { token })
      check(msgs.status === 200 && msgs.data.length === 2, 'the thread has both messages', JSON.stringify(msgs).slice(0, 200))
      check((await call('POST', `/tickets/${ticketId}/close`, { token })).status === 200, 'close the ticket')
      await c.query('delete from support_tickets where id = $1', [ticketId]).catch(() => {})
    }

    // ---- files ---------------------------------------------------------------------------------------------------
    const receiptNo = fees.flatMap((f) => f.receipts)[0]?.receiptNo
    if (receiptNo) {
      const pdf = await call('GET', `/files/receipt/${encodeURIComponent(receiptNo)}`, { token })
      check(pdf.status === 200 && !!pdf.bytes && /pdf|image/.test(pdf.type ?? ''), 'download a receipt', JSON.stringify(pdf))
    } else console.log('SKIP  download a receipt (the demo student has no payment)')
    const { rows: [other] } = await c.query<{ id: string }>(`select d.id from registration_documents d join registrations r on r.id = d.registration_id where r.person_id <> $1 limit 1`, [p.id])
    if (other) check((await call('GET', `/files/document/${other.id}`, { token })).status === 404, "another student's document is not found (404)")
    check((await call('GET', '/files/whatever/1', { token })).status === 404, 'an unknown file kind is 404')

    // ---- a first-time password must be changed first; the change ends older tokens ------------------------------
    await c.query('update users set must_change_password = true where id = $1', [studentId])
    const blocked = await call('GET', '/home', { token })
    check(blocked.status === 403 && blocked.code === 'must_change_password', 'a pending password change blocks everything else', JSON.stringify(blocked))
    const changed = await call('POST', '/auth/change-password', { token, json: { current: PW, next: NEW_PW } })
    const token2: string = changed.data?.token
    check(changed.status === 200 && !!token2, 'change the password: a new token', JSON.stringify(changed))
    check((await call('GET', '/me', { token })).status === 401, 'the old token stops working')
    check((await call('GET', '/me', { token: token2 })).status === 200, 'the new token works')

    // ---- signing out ----------------------------------------------------------------------------------------------
    check((await call('POST', '/auth/logout', { token: token2 })).status === 200, 'sign out')
    check((await call('GET', '/me', { token: token2 })).status === 401, 'a signed-out token stops working at once')
    const again = await call('POST', '/auth/login', { json: { email: STUDENT_EMAIL, password: NEW_PW } })
    check(again.status === 200 && !!again.data?.token, 'signs in with the new password')
  } finally {
    await c.end()
  }
  console.log(failed ? `\n${failed} FAILED` : '\nALL PASSED')
  process.exit(failed ? 1 : 0)
}

main().catch((e) => { console.error(e); process.exit(1) })
