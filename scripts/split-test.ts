// The permissions split, against the real DB in ONE rolled-back transaction: seeing one area never shows another's
// money or personal details. The same functions the screens use are called as a counselor (who may see both) and as
// a trainer / academic manager (who may not).
import { eq, sql } from 'drizzle-orm'
import { db, pool } from '../lib/db/client'
import { branches, departments, lookups, users } from '../lib/db/schema'
import { applyTenant, type Actor, type Tx } from '../lib/db/withTenant'
import { createRegistration, listRegistrations, registrationDetails } from '../modules/registrations/service'
import { recordPayment, studentFees } from '../modules/fees/service'
import { dashboard, reports } from '../modules/reports/service'
import { certificateDesk } from '../modules/certificates/documents'
import { listDocuments } from '../modules/documents/service'
import { EXPORTS } from '../modules/exports/lists'
import { can } from '../lib/auth/permissions'

class Rollback extends Error {}
let failed = 0
const check = (n: string, ok: boolean, x = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x ? ' - ' + x : ''}`); if (!ok) failed++ }
const as = async (tx: Tx, a: Actor) => { await tx.execute(sql`reset role`); await applyTenant(tx, a) }

async function main() {
  try {
    await db.transaction(async (tx) => {
      const [b] = await tx.insert(branches).values({ code: 'SPL', name: 'Split test', status: 'active' }).returning()
      const [u] = await tx.insert(users).values({ branchId: b.id, name: 'split', email: 'split@split.test.invalid', passwordHash: 'x' }).returning()
      const [dept] = await tx.select().from(departments).limit(1)
      const [cash] = await tx.select().from(lookups).where(eq(lookups.value, 'Cash'))
      const counselor: Actor = { userId: u.id, role: 'counselor', branchId: b.id }
      const trainer: Actor = { ...counselor, role: 'trainer' }
      const academic: Actor = { ...counselor, role: 'academic_manager' }
      const accountant: Actor = { ...counselor, role: 'accountant' }
      await as(tx, counselor)
      const reg = await createRegistration(tx, counselor, { person: { firstName: 'Split', lastName: 'Student', phone: '9844400001' }, profile: { fatherName: 'Dad', aadhaarNo: '234567890124', address: 'Street 1' }, departmentId: dept.id, totalFee: 2000000, enrollmentDate: '2026-07-01' })
      await recordPayment(tx, counselor, { registrationId: reg.id, amount: 500000, modeId: cash.id, nextInstallmentDate: '2026-11-01', nextInstallmentAmount: 500000 })

      // the student list
      const row = async (a: Actor) => (await listRegistrations(tx, a, { limit: 50 })).rows.find((r) => r.id === reg.id)!
      check('a counselor sees the total fee in the student list', (await row(counselor)).totalFee === 2000000)
      check('a trainer sees the student but not the fee', (await row(trainer)).totalFee === null)

      // the View popup
      const dc = (await registrationDetails(tx, counselor, reg.id))!, dt = (await registrationDetails(tx, trainer, reg.id))!
      check('a counselor sees Aadhaar, parents, address and fees in View', !!dc.aadhaarNo && dc.fatherName === 'Dad' && dc.address === 'Street 1' && dc.balance === 1500000)
      check('a trainer sees none of them', dt.aadhaarNo === null && dt.fatherName === null && dt.address === null && dt.totalFee === null && dt.balance === null && dt.installments.length === 0)
      check('... and the popup knows what to hide', !dt.sees.money && !dt.sees.pii && dc.sees.money && dc.sees.pii)

      // the fees page
      let blocked = false
      try { await tx.execute(sql`savepoint s`); await studentFees(tx, trainer, reg.id) } catch { blocked = true; await tx.execute(sql`rollback to savepoint s`) }
      check('a trainer cannot open a student’s fees page', blocked)
      check('a counselor can', (await studentFees(tx, counselor, reg.id))?.row.balance === 1500000)

      // documents: payment proofs only for whoever sees fees
      check('documents: a trainer may list them (not payment proofs)', (await listDocuments(tx, trainer, reg.id)).every((d) => d.kind !== 'payment_proof'))

      // reports
      await as(tx, academic)
      const dAm = await dashboard(tx, academic, b.id), rAm = await reports(tx, academic, b.id)
      check('the academic manager’s dashboard has no money', !dAm.money && dAm.feesCollected.total === 0 && dAm.pendingDues === 0)
      check('... nor their reports', !rAm.money && rAm.branches.every((x) => x.collected === 0 && x.pending === 0) && rAm.statuses.every((x) => x.fees === 0 && x.collected === 0))
      await as(tx, accountant)
      const dAc = await dashboard(tx, accountant, b.id)
      check('accounts sees the money', dAc.money && dAc.feesCollected.total >= 500000)

      // the certificate desk
      await as(tx, trainer)
      const desk = await certificateDesk(tx, trainer, { list: 'requests', today: '2026-10-21', branchId: b.id })
      const mine = desk.rows.find((r) => r.registrationId === reg.id)
      check('the certificate desk tells a trainer fees are due, not how much', desk.feesHidden && (!mine || (mine.balance === 1 && mine.totalFee === 0)))

      // exports: each list needs its own Download tick
      check('every downloadable list names its Download tick', Object.values(EXPORTS).every((d) => d.perm[0] === 'export'))
      check('a front desk login cannot download the student list', !can('front_desk', 'export', 'registration'))
      throw new Rollback()
    })
  } catch (e) { if (!(e instanceof Rollback)) { console.error(e); failed++ } }
  await pool.end()
  console.log(failed ? `\n${failed} FAILED` : '\nall checks passed (rolled back, DB untouched)')
  process.exitCode = failed ? 1 : 0
}
main()
