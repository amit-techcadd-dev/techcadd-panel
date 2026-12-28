// Registration links (modules/registrations/links.ts) against the real DB. The student's side runs on its own
// connection, so the link is made for real (in an existing branch) and removed again at the end; the registration
// made from the request is in a rolled-back transaction.
import { sql } from 'drizzle-orm'
import { db, pool } from '../lib/db/client'
import { applyTenant, withTenant, type Actor } from '../lib/db/withTenant'
import { linkDetailsInput, createRegLink, listRegLinks, markRegLinkUsed, openRegLink, regLinkDetails, submitRegLink, cancelRegLink } from '../modules/registrations/links'
import { createRegistration } from '../modules/registrations/service'

class Rollback extends Error {}
let failed = 0
const check = (n: string, ok: boolean, x = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x ? ' - ' + x : ''}`); if (!ok) failed++ }
const fails = async (n: string, fn: () => Promise<unknown>, re: RegExp) => { try { await fn(); check(n, false, 'expected error') } catch (e) { check(n, re.test(String(e)), String(e).slice(0, 110)) } }

async function main() {
  const made: string[] = []
  try {
    const [u] = (await pool.query(`select u.id, u.branch_id from users u join user_roles r on r.user_id = u.id join branches b on b.id = u.branch_id
      where r.role in ('branch_manager', 'counselor') and u.deleted_at is null and b.status = 'active' limit 1`)).rows
    if (!u) { console.log('SKIP  no branch staff in this database'); return }
    const counselor: Actor = { userId: u.id, role: 'counselor', branchId: u.branch_id }
    const trainer: Actor = { ...counselor, role: 'trainer' }
    await fails('a trainer cannot make registration links', () => withTenant(trainer, (tx) => createRegLink(tx, trainer)), /Forbidden/)

    const l = await withTenant(counselor, (tx) => createRegLink(tx, counselor))
    made.push(l.id)
    check('a link is made, valid 7 days', new Date(l.expiresAt).getTime() - Date.now() > 6.9 * 864e5)
    check('only the hash of the token is kept', (await pool.query('select 1 from registration_links where token_hash = $1', [l.token])).rowCount === 0)

    check('the link opens', (await openRegLink(l.token)).ok)
    check('it opens again, on any browser, until the details are sent', (await openRegLink(l.token)).ok)
    const [occ] = (await pool.query(`select id from lookups where kind = 'occupation_type' limit 1`)).rows
    const full = { firstName: 'Link', lastName: 'Student', phone: '9876500011', dob: '2004-05-06', gender: 'male', email: 'link.student@example.com', address: '12 Model Town, Jalandhar',
      fatherName: 'Dad', motherName: 'Mom', guardianPhone: '9876500012', occupationTypeId: occ?.id, qualification: 'B.Tech', schoolOrCollege: 'LPU', aadhaarNo: null, altPhone: '' }
    await fails('every required field is asked for (date of birth, gender, parents, address…)', () => submitRegLink(l.token, { firstName: 'Link', phone: '9876500011' }), /date of birth[\s\S]*gender[\s\S]*father/i)
    check('the last name may be left empty', linkDetailsInput.parse({ ...full, lastName: '' }).lastName === null)
    await submitRegLink(l.token, full)
    const after = await openRegLink(l.token)
    check('once sent, the link is closed', !after.ok && /already sent/.test(after.why))
    await fails('it cannot be sent a second time', () => submitRegLink(l.token, full), /already sent/)

    const rows = await withTenant(counselor, (tx) => listRegLinks(tx, counselor))
    check('the request waits on the Registrations page', rows.some((r) => r.id === l.id && r.status === 'submitted' && r.name === 'Link Student' && r.phone === '9876500011'))
    // head office reaches every branch: the list follows the branch picked in the switcher
    const sees = async (branchId: string | null) => { const head: Actor = { userId: u.id, role: 'super_admin', branchId }; return (await withTenant(head, (tx) => listRegLinks(tx, head))).some((r) => r.id === l.id) }
    check('head office in this branch sees the request', await sees(u.branch_id))
    check('head office in all branches sees it too', await sees(null))
    const [other] = (await pool.query('select id from branches where id <> $1 limit 1', [u.branch_id])).rows
    if (other) check('head office in another branch does not', !(await sees(other.id)))
    const det = await withTenant(counselor, (tx) => regLinkDetails(tx, counselor, l.id))
    check('the counselor gets the details to fill the form with', det?.details.firstName === 'Link' && det.details.dob === '2004-05-06' && det.details.fatherName === 'Dad')

    // registering from it: the counselor adds course and fees; the link is then registered (rolled back)
    try {
      await db.transaction(async (tx) => {
        await applyTenant(tx, counselor)
        const [dept] = (await tx.execute<{ id: string }>(sql`select id from departments limit 1`)).rows
        const d = det!.details
        const reg = await createRegistration(tx, counselor, { person: { firstName: d.firstName, lastName: d.lastName, phone: d.phone }, profile: { fatherName: d.fatherName, dob: d.dob }, departmentId: dept.id, totalFee: 500000, enrollmentDate: '2026-10-21' })
        await markRegLinkUsed(tx, l.id, reg.id)
        const [s] = (await tx.execute<{ status: string; registration_id: string }>(sql`select status, registration_id from registration_links where id = ${l.id}`)).rows
        check('registered from the request: the link is done, with the registration', s.status === 'registered' && s.registration_id === reg.id)
        let twice = false
        try { await tx.execute(sql`savepoint s`); await markRegLinkUsed(tx, l.id, reg.id) } catch { twice = true; await tx.execute(sql`rollback to savepoint s`) }
        check('a request is registered only once', twice)
        throw new Rollback()
      })
    } catch (e) { if (!(e instanceof Rollback)) throw e }

    await withTenant(counselor, (tx) => cancelRegLink(tx, counselor, l.id))
    const gone = await openRegLink(l.token)
    check('taken back: the link stops working', !gone.ok && /not valid any more/.test(gone.why))
  } catch (e) { console.error(e); failed++ }
  if (made.length) await pool.query('delete from registration_links where id = any($1::uuid[])', [made])
  await pool.end()
  console.log(failed ? `\n${failed} FAILED` : '\nall checks passed (the test link was removed)')
  process.exitCode = failed ? 1 : 0
}
main()
