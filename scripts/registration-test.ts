// Registration flow against the real DB, inside ONE transaction that is rolled back.
import { eq, sql } from 'drizzle-orm'
import { db, pool } from '../lib/db/client'
import { branches, departments, enquiries, persons, users } from '../lib/db/schema'
import { applyTenant, type Actor, type Tx } from '../lib/db/withTenant'
import { createEnquiry } from '../modules/enquiries/service'
import { createRegistration, listRegistrations, registrationHistory, transitionRegistration } from '../modules/registrations/service'

class Rollback extends Error {}
let failed = 0
const check = (n: string, ok: boolean, x = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x ? ' - ' + x : ''}`); if (!ok) failed++ }
async function throws(tx: Tx, name: string, fn: () => Promise<unknown>, match?: RegExp) {
  await tx.execute(sql`savepoint sp`)
  try { await fn(); check(name, false, 'expected error') }
  catch (e) {
    await tx.execute(sql`rollback to savepoint sp`)
    check(name, !match || match.test(String(e)), match ? String(e).slice(0, 70) : '')
  }
}

async function main() {
  try {
    await db.transaction(async (tx) => {
      const [a] = await tx.insert(branches).values({ code: 'RA1', name: 'Reg A' }).returning()
      const [ua] = await tx.insert(users).values({ branchId: a.id, name: 'Counselor', email: 'rc@test.invalid', passwordHash: 'x' }).returning()
      const [dept] = await tx.select().from(departments).limit(1)
      const actA: Actor = { userId: ua.id, role: 'counselor', branchId: a.id }
      const mgr: Actor = { ...actA, role: 'branch_manager' }
      await applyTenant(tx, actA)

      const e = await createEnquiry(tx, actA, { person: { firstName: 'Neha', phone: '9812345678' }, departmentId: dept.id, proposedFee: 2000000 })
      const reg = await createRegistration(tx, actA, {
        enquiryId: e.enquiry.id, enrollmentDate: '2026-10-01',
        profile: { fatherName: 'R. Verma', dob: '2005-04-09', guardianPhone: '9811111111', email: 'neha@test.invalid', address: 'Ludhiana' },
      })
      check('registration number format', /^REG-\d{4}-RA1-0001$/.test(reg.regNo), reg.regNo)
      check('fee, department carried over from the enquiry (nothing retyped)', reg.totalFee === 2000000 && reg.departmentId === dept.id)
      const [p] = await tx.select().from(persons).where(eq(persons.id, reg.personId))
      check('father/DOB/email saved on the PERSON (one source)', p.fatherName === 'R. Verma' && p.dob === '2005-04-09' && p.email === 'neha@test.invalid')
      const [enq] = await tx.select().from(enquiries).where(eq(enquiries.id, e.enquiry.id))
      check('enquiry auto-moved to joined', enq.status === 'joined')
      await throws(tx, 'same enquiry cannot be registered twice', () => createRegistration(tx, actA, { enquiryId: e.enquiry.id, enrollmentDate: '2026-10-01' }), /already/)

      const walk = await createRegistration(tx, actA, { person: { firstName: 'Walk', phone: '9700000001' }, departmentId: dept.id, totalFee: 500000, enrollmentDate: '2026-10-02' })
      check('walk-in registration gets next number', walk.regNo.endsWith('-0002'))
      await throws(tx, 'missing fee rejected', () => createRegistration(tx, actA, { person: { firstName: 'X', phone: '9700000002' }, departmentId: dept.id, enrollmentDate: '2026-10-02' }), /fee/i)

      const up = await createRegistration(tx, actA, { person: { firstName: 'Neha', phone: '9812345678' }, departmentId: dept.id, totalFee: 900000, enrollmentDate: '2026-11-01', kind: 'upgrade', previousRegistrationId: reg.id })
      check('upgrade links to previous registration for the SAME person', up.previousRegistrationId === reg.id && up.personId === reg.personId)
      await throws(tx, 'upgrade for a different student rejected', () => createRegistration(tx, actA, { person: { firstName: 'Walk', phone: '9700000001' }, departmentId: dept.id, totalFee: 1, enrollmentDate: '2026-11-01', kind: 'upgrade', previousRegistrationId: reg.id }), /same student/)

      await throws(tx, 'discontinue needs a reason', () => transitionRegistration(tx, actA, { registrationId: reg.id, to: 'discontinued' }), /reason/)
      await transitionRegistration(tx, actA, { registrationId: reg.id, to: 'on_hold', note: 'exam break' })
      await transitionRegistration(tx, actA, { registrationId: reg.id, to: 'active' })
      await transitionRegistration(tx, actA, { registrationId: reg.id, to: 'discontinued', note: 'moved city' })
      await throws(tx, 'counselor cannot reactivate a discontinued student', () => transitionRegistration(tx, actA, { registrationId: reg.id, to: 'active' }), /Forbidden/)
      const back = await transitionRegistration(tx, mgr, { registrationId: reg.id, to: 'active', note: 'returned' })
      check('branch manager can reactivate', back.status === 'active')
      const hist = await registrationHistory(tx, actA, reg.id)
      check('full history kept', hist.map((h) => h.toStatus).join() === 'active,on_hold,active,discontinued,active')

      const list = await listRegistrations(tx, actA, { q: '5678' })
      check('search by phone finds both registrations of the student', list.total === 2, String(list.total))
      await throws(tx, 'accountant cannot create registrations', () => createRegistration(tx, { ...actA, role: 'accountant' }, { person: { firstName: 'Z', phone: '9700000009' }, departmentId: dept.id, totalFee: 1, enrollmentDate: '2026-10-02' }), /Forbidden/)
      throw new Rollback()
    })
  } catch (e) {
    if (!(e instanceof Rollback)) { console.error(e); failed++ }
  }
  await pool.end()
  console.log(failed ? `\n${failed} FAILED` : '\nall checks passed (rolled back, DB untouched)')
  process.exitCode = failed ? 1 : 0
}
main()
