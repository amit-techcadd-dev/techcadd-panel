// Changing a registration's course, against the real DB in ONE rolled-back transaction: the new course's fee with the
// same GST and the same discount; what was paid stays paid; the ledger and the coming installments follow.
import { eq, sql } from 'drizzle-orm'
import { db, pool } from '../lib/db/client'
import { branches, courses, departments, lookups, users } from '../lib/db/schema'
import { applyTenant, type Actor } from '../lib/db/withTenant'
import { createRegistration } from '../modules/registrations/service'
import { changeRegistrationCourse, getBalance, recordPayment } from '../modules/fees/service'
import { courseChangeFees } from '../modules/fees/course-change'

class Rollback extends Error {}
let failed = 0
const check = (n: string, ok: boolean, x = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x ? ' - ' + x : ''}`); if (!ok) failed++ }
const R = (rupees: number) => rupees * 100

async function main() {
  // the sum alone: ₹40,000 + 18% GST = ₹47,200; offered at ₹42,200 (₹5,000 off); ₹10,000 paid; moved to a ₹50,000 course
  const base = { listFee: R(47200), totalFee: R(42200), courseFee: 3576271, gstAmount: R(42200) - 3576271, paid: R(10000) }
  const up = courseChangeFees(base, R(50000))
  check('new course fee with the same GST', Math.abs(up.newList - R(59000)) <= 1, String(up.newList))
  check('same discount kept', up.discount === R(5000))
  check('new total = new fee - discount', Math.abs(up.newTotal - R(54000)) <= 1, String(up.newTotal))
  check('balance = new total - paid', up.newBalance === up.newTotal - R(10000))
  check('paid more than a cheap course\'s full fee: refused', courseChangeFees(base, R(8000)).paidTooMuch)
  // ₹40,500 offered at ₹35,500, ₹25,500 paid, moved to a ₹28,500 course: ₹28,500 - ₹5,000 = ₹23,500 is below what was
  // paid, so the discount is cut to ₹3,000: total ₹25,500, nothing more to pay
  const cut = courseChangeFees({ listFee: R(40500), totalFee: R(35500), courseFee: null, gstAmount: null, paid: R(25500) }, R(28500))
  check('paid fits the full fee: allowed', !cut.paidTooMuch)
  check('discount cut to what was paid', cut.discount === R(3000) && cut.discountCut === R(2000), String(cut.discount))
  check('new total = what was paid, balance 0', cut.newTotal === R(25500) && cut.newBalance === 0, `${cut.newTotal} / ${cut.newBalance}`)
  check('paid exactly the full fee: allowed, no discount', (() => { const x = courseChangeFees({ listFee: R(40500), totalFee: R(35500), courseFee: null, gstAmount: null, paid: R(28500) }, R(28500)); return !x.paidTooMuch && x.discount === 0 && x.newBalance === 0 })())
  check('paid more than the full fee: refused', courseChangeFees({ listFee: R(40500), totalFee: R(35500), courseFee: null, gstAmount: null, paid: R(30000) }, R(28500)).paidTooMuch)
  try {
    await db.transaction(async (tx) => {
      const [a] = await tx.insert(branches).values({ code: 'CCT', name: 'Course Change Branch', status: 'active' }).returning()
      const [u] = await tx.insert(users).values({ branchId: a.id, name: 'ho', email: 'ho@coursechange.test.invalid', passwordHash: 'x' }).returning()
      const [dept] = await tx.select().from(departments).limit(1)
      const [mode] = await tx.select().from(lookups).where(eq(lookups.kind, 'payment_mode')).limit(1)
      const [c1] = await tx.insert(courses).values({ departmentId: dept.id, title: 'CCT Basic', baseFee: R(40000) }).returning()
      const [c2] = await tx.insert(courses).values({ departmentId: dept.id, title: 'CCT Advanced', baseFee: R(50000) }).returning()
      const [c3] = await tx.insert(courses).values({ departmentId: dept.id, title: 'CCT Short', baseFee: R(30000) }).returning()
      const ho: Actor = { userId: u.id, role: 'super_admin', branchId: a.id }
      await applyTenant(tx, ho)
      const r = await createRegistration(tx, ho, { person: { firstName: 'Move', phone: '9822299101' }, departmentId: dept.id, courseId: c1.id,
        listFee: R(47200), totalFee: R(42200), courseFee: 3576271, gstAmount: R(42200) - 3576271, enrollmentDate: '2026-07-01' })
      const regId = (r as { id: string }).id
      await recordPayment(tx, ho, { registrationId: regId, amount: R(10000), modeId: mode.id, nextInstallmentDate: '2026-12-31', nextInstallmentAmount: R(32200) })

      let err = ''
      await tx.execute(sql`savepoint s`)
      try { await changeRegistrationCourse(tx, ho, { registrationId: regId, courseId: c2.id, reason: '' }) } catch (e) { err = (e as Error).message }
      await tx.execute(sql`rollback to savepoint s`)
      check('a reason is required', /why/i.test(err), err)

      const res = await changeRegistrationCourse(tx, ho, { registrationId: regId, courseId: c2.id, reason: 'asked for the advanced course' })
      const b = await getBalance(tx, regId)
      check('total fees now the advanced course less the same discount', Math.abs(Number(b.charged) - Number(b.discounted) - R(54000)) <= 1, `${b.charged - b.discounted}`)
      check('paid stays paid', Number(b.paid) === R(10000))
      check('balance = ₹54,000 - ₹10,000', Math.abs(Number(b.balance) - R(44000)) <= 1, `${b.balance} / ${res.balance}`)
      const [inst] = (await tx.execute<{ n: string }>(sql`select coalesce(sum(amount),0) as n from installments where registration_id = ${regId} and status = 'scheduled'`)).rows
      check('coming installments add up to the balance', Number(inst.n) === Number(b.balance), inst.n)
      const [reg] = (await tx.execute<{ course_id: string; total_fee: number; list_fee: number }>(sql`select course_id, total_fee, list_fee from registrations where id = ${regId}`)).rows
      check('the registration shows the new course and fees', reg.course_id === c2.id && Number(reg.total_fee) === Number(b.charged) - Number(b.discounted) && Math.abs(Number(reg.list_fee) - R(59000)) <= 1)

      await changeRegistrationCourse(tx, ho, { registrationId: regId, courseId: c3.id, reason: 'moved to the short course' })
      const b2 = await getBalance(tx, regId)
      // ₹30,000 + 18% = ₹35,400, less ₹5,000 = ₹30,400; ₹10,000 paid → ₹20,400
      check('cheaper course: total and balance come down', Math.abs(Number(b2.charged) - Number(b2.discounted) - R(30400)) <= 1 && Math.abs(Number(b2.balance) - R(20400)) <= 1, `${b2.charged - b2.discounted} / ${b2.balance}`)
      const [inst2] = (await tx.execute<{ n: string }>(sql`select coalesce(sum(amount),0) as n from installments where registration_id = ${regId} and status = 'scheduled'`)).rows
      check('installments shrink with it', Number(inst2.n) === Number(b2.balance), inst2.n)
      throw new Rollback()
    })
  } catch (e) { if (!(e instanceof Rollback)) { console.error(e); failed++ } }
  await pool.end()
  console.log(failed ? `${failed} FAILED` : 'all passed')
  process.exit(failed ? 1 : 0)
}
main()
