// "Request registration" against the real DB, inside ONE transaction that is rolled back: a telecaller asks, a
// counselor sees it and registers, and the admission is credited to the telecaller.
import { sql } from 'drizzle-orm'
import { db, pool } from '../lib/db/client'
import { branches, departments, users } from '../lib/db/schema'
import { applyTenant, type Actor, type Tx } from '../lib/db/withTenant'
import { createEnquiry, listEnquiries } from '../modules/enquiries/service'
import { cancelRegistrationRequest, listRegistrationRequests, requestRegistration } from '../modules/enquiries/reg-requests'
import { createRegistration } from '../modules/registrations/service'
import { teamProgress } from '../modules/reports/team-progress'

class Rollback extends Error {}
let failed = 0
const check = (n: string, ok: boolean, x = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x ? ' - ' + x : ''}`); if (!ok) failed++ }
async function throws(tx: Tx, name: string, fn: () => Promise<unknown>, match: RegExp) {
  await tx.execute(sql`savepoint sp`)
  try { await fn(); check(name, false, 'expected error') } catch (e) { await tx.execute(sql`rollback to savepoint sp`); check(name, match.test(String(e)), String(e).slice(0, 90)) }
}

async function main() {
  // the branch and its people are saved for the run (the counselor list is read on its own connection) and removed after
  const [a] = await db.insert(branches).values({ code: 'RQ1', name: 'Req Branch Test' }).returning()
  const [cou] = await db.insert(users).values({ branchId: a.id, name: 'Req Counselor', email: 'rqc@test.invalid', passwordHash: 'x' }).returning()
  const [tel] = await db.insert(users).values({ branchId: a.id, name: 'Req Telecaller', email: 'rqt@test.invalid', passwordHash: 'x' }).returning()
  await db.execute(sql`insert into user_roles (user_id, role) values (${cou.id}, 'counselor'), (${tel.id}, 'telecaller')`)
  try {
    await db.transaction(async (tx) => {
      const [dept] = await tx.select().from(departments).limit(1)
      const c: Actor = { userId: cou.id, role: 'counselor', branchId: a.id }
      const t: Actor = { userId: tel.id, role: 'telecaller', branchId: a.id }

      await applyTenant(tx, c)
      const e = await createEnquiry(tx, c, { person: { firstName: 'Asked', phone: '9000000501' }, departmentId: dept.id, proposedFee: 1500000, lead: { visited: false, callDone: false } })
      await tx.execute(sql`update enquiries set assigned_to = ${tel.id} where id = ${e.enquiry.id}`)

      await throws(tx, 'a counselor without the tick cannot request', () => requestRegistration(tx, c, { enquiryId: e.enquiry.id }), /Forbidden/)
      await applyTenant(tx, t)
      await throws(tx, 'only a counselor of the branch can be picked', () => requestRegistration(tx, t, { enquiryId: e.enquiry.id, counselorId: tel.id }), /counselor of the lead/)
      await requestRegistration(tx, t, { enquiryId: e.enquiry.id, counselorId: cou.id, note: 'Coming tomorrow' })
      const mine = (await listEnquiries(tx, t, { mine: true, limit: 10 })).rows.find((r) => r.id === e.enquiry.id)
      check('the lead shows the request as mine', !!mine?.regRequestMine && mine.regRequestTo === 'Req Counselor', JSON.stringify({ by: mine?.regRequestBy, to: mine?.regRequestTo }))

      await applyTenant(tx, c)
      const reqs = await listRegistrationRequests(tx, c)
      const r = reqs.find((x) => x.enquiryId === e.enquiry.id)
      check('the counselor sees it, addressed to them', !!r && r.toMe && r.by === 'Req Telecaller' && r.note === 'Coming tomorrow')
      check('a telecaller (no registering) sees no list', (await listRegistrationRequests(tx, t)).length === 0)
      await throws(tx, 'only the one who asked can take it back', () => cancelRegistrationRequest(tx, c, e.enquiry.id), /Only the one who asked/)

      const reg = await createRegistration(tx, c, { enquiryId: e.enquiry.id, enrollmentDate: '2026-11-19' })
      const [row] = (await tx.execute<{ credit_to: string | null }>(sql`select credit_to from registrations where id = ${reg.id}`)).rows
      check('the registration is credited to the telecaller', row.credit_to === tel.id)
      check('it leaves the counselor’s request list', !(await listRegistrationRequests(tx, c)).some((x) => x.enquiryId === e.enquiry.id))
      await applyTenant(tx, t)
      await throws(tx, 'a registered lead cannot be requested', () => requestRegistration(tx, t, { enquiryId: e.enquiry.id }), /already registered/)

      // a second lead: the telecaller asks, then takes it back
      await applyTenant(tx, c)
      const e2 = await createEnquiry(tx, c, { person: { firstName: 'Back', phone: '9000000502' }, departmentId: dept.id, proposedFee: 1000000, lead: { visited: false, callDone: false } })
      await tx.execute(sql`update enquiries set assigned_to = ${tel.id} where id = ${e2.enquiry.id}`)
      await applyTenant(tx, t)
      await requestRegistration(tx, t, { enquiryId: e2.enquiry.id })
      await cancelRegistrationRequest(tx, t, e2.enquiry.id)
      const [x] = (await tx.execute<{ by: string | null }>(sql`select reg_request_by as by from enquiries where id = ${e2.enquiry.id}`)).rows
      check('taking it back clears the request', x.by === null)
      throw new Rollback()
    })
  } catch (e) {
    if (!(e instanceof Rollback)) { console.error(e); failed++ }
  } finally {
    // (a database with the HR module makes an employee row for each user: remove it first)
    if (((await db.execute(sql`select to_regclass('public.hr_employees') is not null as ok`)).rows[0] as { ok: boolean }).ok)
      await db.execute(sql`delete from hr_employees where user_id in (${cou.id}, ${tel.id})`)
    await db.execute(sql`delete from user_roles where user_id in (${cou.id}, ${tel.id})`)
    await db.execute(sql`delete from users where id in (${cou.id}, ${tel.id})`)
    await db.execute(sql`delete from branches where id = ${a.id}`)
  }
  // Team Progress reads on its own connection: check its query runs on the real data and has the new column
  const today = new Date().toISOString().slice(0, 10)
  const tp = await teamProgress({ userId: '00000000-0000-0000-0000-000000000000', role: 'super_admin', branchId: null }, { from: `${today.slice(0, 8)}01`, to: today })
  check('Team Progress runs and reports requested registrations', tp.every((r) => typeof r.requested === 'number' && r.requestedDone <= r.requested), `${tp.length} people`)
  await pool.end()
  console.log(failed ? `\n${failed} FAILED` : '\nall checks passed (rolled back, DB untouched)')
  process.exitCode = failed ? 1 : 0
}
main()
