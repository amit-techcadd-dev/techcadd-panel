// Fee ledger against the real DB, inside ONE transaction that is rolled back.
import { eq, sql } from 'drizzle-orm'
import { db, pool } from '../lib/db/client'
import { branches, departments, lookups, users } from '../lib/db/schema'
import { applyTenant, type Actor, type Tx } from '../lib/db/withTenant'
import { applyDiscount, getBalance, listFees, listReceipts, recordPayment } from '../modules/fees/service'
import { createRegistration } from '../modules/registrations/service'

class Rollback extends Error {}
let failed = 0
const check = (n: string, ok: boolean, x = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x ? ' - ' + x : ''}`); if (!ok) failed++ }
async function throws(tx: Tx, name: string, fn: () => Promise<unknown>, match?: RegExp) {
  await tx.execute(sql`savepoint sp`)
  try { await fn(); check(name, false, 'expected error') }
  catch (e) {
    await tx.execute(sql`rollback to savepoint sp`)
    const msg = String(e) + ' ' + String((e as { cause?: unknown }).cause ?? '')
    check(name, !match || match.test(msg), match ? msg.slice(0, 100).replace(/s+/g, ' ') : '')
  }
}

async function main() {
  try {
    await db.transaction(async (tx) => {
      const [a] = await tx.insert(branches).values({ code: 'FA1', name: 'Fee A' }).returning()
      const [b] = await tx.insert(branches).values({ code: 'FB1', name: 'Fee B' }).returning()
      const [ua] = await tx.insert(users).values({ branchId: a.id, name: 'Acct', email: 'fa@test.invalid', passwordHash: 'x' }).returning()
      const [ub] = await tx.insert(users).values({ branchId: b.id, name: 'Acct B', email: 'fb@test.invalid', passwordHash: 'x' }).returning()
      const [dept] = await tx.select().from(departments).limit(1)
      const [cash] = await tx.select().from(lookups).where(eq(lookups.value, 'Cash'))
      const counselor: Actor = { userId: ua.id, role: 'counselor', branchId: a.id }
      const acct: Actor = { ...counselor, role: 'accountant' }
      const mgr: Actor = { ...counselor, role: 'branch_manager' }
      const acctB: Actor = { userId: ub.id, role: 'accountant', branchId: b.id }

      await applyTenant(tx, counselor)
      const reg = await createRegistration(tx, counselor, { person: { firstName: 'Fee Student', phone: '9855500001' }, departmentId: dept.id, totalFee: 3000000, enrollmentDate: '2026-10-01' })
      let bal = await getBalance(tx, reg.id)
      check('registration posts a CHARGE: balance = total fee', bal.charged === 3000000 && bal.balance === 3000000)

      await throws(tx, 'counselor cannot take payments', () => recordPayment(tx, counselor, { registrationId: reg.id, amount: 100, modeId: cash.id }), /Forbidden/)
      await throws(tx, 'partial payment WITHOUT next installment is rejected (fildes.md rule)', () => recordPayment(tx, acct, { registrationId: reg.id, amount: 1000000, modeId: cash.id }), /mandatory/)
      await throws(tx, 'overpayment rejected', () => recordPayment(tx, acct, { registrationId: reg.id, amount: 3000001, modeId: cash.id, nextInstallmentDate: '2026-11-01', nextInstallmentAmount: 1 }), /more than/)

      const p1 = await recordPayment(tx, acct, { registrationId: reg.id, amount: 1000000, modeId: cash.id, nextInstallmentDate: '2026-11-01', nextInstallmentAmount: 1000000 })
      check('payment reduces balance', p1.balanceAfter === 2000000 && (await getBalance(tx, reg.id)).balance === 2000000)
      check('receipt numbered in financial-year format', /^RCP-FA1-\d{4}-\d{2}-00001$/.test(p1.receipt.receiptNo), p1.receipt.receiptNo)

      const p2 = await recordPayment(tx, acct, { registrationId: reg.id, amount: 1000000, modeId: cash.id, nextInstallmentDate: '2026-12-01', nextInstallmentAmount: 1000000 })
      check('receipt numbers are sequential and gapless', p2.receipt.receiptNo.endsWith('-00002'))

      const fees = await listFees(tx, acct)
      const row = fees.find((f) => f.registrationId === reg.id)!
      check('fee list shows the single next installment (Dec, not Nov)', row.nextDue === '2026-12-01' && row.balance === 1000000, `${row.nextDue}`)

      // discount rules: > 25% of fee needs a manager
      await throws(tx, 'accountant cannot give a 27% discount', () => applyDiscount(tx, acct, { registrationId: reg.id, amount: 800000, reason: 'festival' }), /manager approval/)
      const afterSmall = await applyDiscount(tx, acct, { registrationId: reg.id, amount: 100000, reason: 'early bird' })
      check('small discount by accountant allowed and lowers balance', afterSmall.balance === 900000 && afterSmall.discounted === 100000)

      const last = await recordPayment(tx, acct, { registrationId: reg.id, amount: 900000, modeId: cash.id })
      check('final payment clears balance with no next installment needed', last.balanceAfter === 0)
      await throws(tx, 'nothing left to pay', () => recordPayment(tx, acct, { registrationId: reg.id, amount: 1, modeId: cash.id }), /Nothing is due/)
      check('all 3 receipts listed', (await listReceipts(tx, acct, reg.id)).length === 3)

      // P10: money history cannot be edited or deleted, even by the table owner path
      await throws(tx, 'ledger row cannot be updated', () => tx.execute(sql`update fee_ledger set amount = 0`), /permission denied|append-only|not allowed/)
      await throws(tx, 'payment cannot be deleted', () => tx.execute(sql`delete from payments`), /permission denied|append-only|not allowed/)
      await throws(tx, 'receipt number cannot be changed', () => tx.execute(sql`update receipts set receipt_no = 'X'`), /permission denied|immutable/)

      // manager may approve a large discount on a fresh registration
      await applyTenant(tx, counselor).catch(() => {})
      const reg2 = await createRegistration(tx, counselor, { person: { firstName: 'Big Disc', phone: '9855500002' }, departmentId: dept.id, totalFee: 1000000, enrollmentDate: '2026-10-01' })
      const md = await applyDiscount(tx, mgr, { registrationId: reg2.id, amount: 400000, reason: 'scholarship' })
      check('manager can approve a 40% discount', md.balance === 600000)

      // RLS: another branch's accountant sees nothing
      await tx.execute(sql`reset role`)
      await applyTenant(tx, acctB)
      check('branch B accountant sees no fee rows of branch A', (await listFees(tx, acctB)).length === 0)
      await throws(tx, 'branch B cannot pay branch A registration', () => recordPayment(tx, acctB, { registrationId: reg.id, amount: 1, modeId: cash.id }), /not found/)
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
