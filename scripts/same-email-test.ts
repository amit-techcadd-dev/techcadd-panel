// A student hired as staff (0156): a student login and a staff login share one e-mail. The password picks the login;
// when both passwords are the same the person chooses; the student app takes the student one; adding staff with a
// student's e-mail is allowed, a second staff login with it is not. Local dev DB only; everything made is removed.
import { pool } from '../lib/db/client'
import { hashPassword } from '../lib/auth/password'
import { login } from '../modules/auth/login'
import { emailOwner } from '../lib/email-taken'
import { withSystem } from '../lib/db/withTenant'

if (!/127\.0\.0\.1:5544|localhost:5544/.test(process.env.DATABASE_URL ?? '')) throw new Error('Refusing to run: DATABASE_URL is not the local dev database (127.0.0.1:5544)')

let failed = 0
const check = (name: string, ok: boolean, info = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? ` - ${info}` : ''}`) }
const ctx = { ip: `same-email-test-${Date.now()}`, userAgent: 'test' }

async function main() {
  const email = `same-${Date.now()}@x.test`
  const ids: string[] = []
  const mk = async (name: string, pw: string, role: string) => {
    const { rows: [u] } = await pool.query<{ id: string }>(`insert into users (name, email, password_hash, is_active, must_change_password) values ($1, $2, $3, true, false) returning id`, [name, email, await hashPassword(pw)])
    await pool.query('insert into user_roles (user_id, role) values ($1, $2)', [u.id, role])
    ids.push(u.id)
    return u.id
  }
  try {
    const student = await mk('Same Student', 'Student@12345', 'student')
    const flag = (await pool.query(`select is_student from users where id = $1`, [student])).rows[0].is_student
    check('the student role marks the login as a student one (trigger)', flag === true)
    // a student login with no student record cannot sign in (login rule): link one
    const { rows: [b] } = await pool.query(`select id from branches limit 1`)
    const { rows: [p] } = await pool.query(`insert into persons (branch_id, first_name, phone, phone_norm, user_id) values ($1, 'Same', '9000000001', '9000000001', $2) returning id`, [b.id, student])
    check('adding staff with a student’s e-mail is allowed', (await withSystem((sys) => emailOwner(sys, email))) === null)
    check('…a second student login with it is not', (await withSystem((sys) => emailOwner(sys, email, null, true))) !== null)
    const staff = await mk('Same Staff', 'Staff@12345', 'employee')
    check('a staff login with the same e-mail is made', !!staff)
    let threw = false
    try { await mk('Second Staff', 'X@12345678', 'employee') } catch { threw = true }
    check('…but not a second staff login', threw)

    const a = await login(email, 'Staff@12345', ctx)
    check('the staff password opens the staff login', a.ok && a.session.userId === staff, JSON.stringify(a.ok ? a.session.role : a.error))
    const s = await login(email, 'Student@12345', ctx)
    check('the student password opens the student login', s.ok && s.session.userId === student && s.session.role === 'student', JSON.stringify(s.ok ? s.session.role : s.error))
    const w = await login(email, 'Wrong@12345', ctx)
    check('a wrong password opens neither', !w.ok && !w.choose)
    await pool.query(`update users set password_hash = $1 where id = $2`, [await hashPassword('Staff@12345'), student])
    const both = await login(email, 'Staff@12345', ctx)
    check('the same password for both: asked which to open', !both.ok && both.choose === true)
    const asStudent = await login(email, 'Staff@12345', ctx, 'student')
    const asStaff = await login(email, 'Staff@12345', ctx, 'staff')
    check('…Student portal opens the student login, Staff panel the staff one', asStudent.ok && asStudent.session.userId === student && asStaff.ok && asStaff.session.userId === staff)
    // removing roles (Settings -> Reset everything, scripts that re-grant roles) must not clash with the staff twin
    let resetErr = ''
    try { await pool.query(`delete from user_roles where user_id = $1`, [student]) } catch (e) { resetErr = String(e) }
    const still = (await pool.query(`select is_student from users where id = $1`, [student])).rows[0].is_student
    check('removing the student’s roles: no clash, still a student login', !resetErr && still === true, resetErr)
    await pool.query(`insert into user_roles (user_id, role) values ($1, 'student')`, [student])
    await pool.query(`delete from persons where id = $1`, [p.id])
  } finally {
    for (const id of ids) {
      await pool.query(`delete from user_roles where user_id = $1`, [id]).catch(() => {})
      await pool.query(`delete from users where id = $1`, [id]).catch(() => {})
    }
    await pool.end()
  }
  console.log(failed ? `\n${failed} FAILED` : '\nall checks passed (test logins removed)')
  process.exit(failed ? 1 : 0)
}
main().catch((e) => { console.error(e); process.exit(1) })
