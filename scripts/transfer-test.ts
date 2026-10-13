// Inter-branch transfer against the real DB in ONE rolled-back transaction: Mohali asks, Phagwara accepts; the
// student, the balance, the coming installments and the login move; the old registration stays, TRANSFERRED.
import { eq, sql } from 'drizzle-orm'
import { db, pool } from '../lib/db/client'
import { branches, departments, lookups, users } from '../lib/db/schema'
import { applyTenant, type Actor, type Tx } from '../lib/db/withTenant'
import { addBatchMember, createBatch } from '../modules/academics/service'
import { getBalance, recordPayment } from '../modules/fees/service'
import { createRegistration } from '../modules/registrations/service'
import { acceptTransferIn, cancelTransfer, listTransfers, rejectTransfer, requestTransfer } from '../modules/registrations/transfer'

class Rollback extends Error {}
let failed = 0
const check = (n: string, ok: boolean, x = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x ? ' - ' + x : ''}`); if (!ok) failed++ }
async function throws(tx: Tx, name: string, fn: () => Promise<unknown>, match?: RegExp) {
  await tx.execute(sql`savepoint sp`)
  try { await fn(); check(name, false, 'expected error') }
  catch (e) { await tx.execute(sql`rollback to savepoint sp`); const msg = String(e); check(name, !match || match.test(msg), match ? msg.slice(0, 120) : '') }
}

async function main() {
  try {
    await db.transaction(async (tx) => {
      const [a] = await tx.insert(branches).values({ code: 'TRA', name: 'Transfer Mohali', status: 'active' }).returning()
      const [b] = await tx.insert(branches).values({ code: 'TRB', name: 'Transfer Phagwara', status: 'active' }).returning()
      const mk = async (name: string, branchId: string) => (await tx.insert(users).values({ branchId, name, email: `${name}@transfer.test.invalid`, passwordHash: 'x' }).returning())[0]
      const [ua, ub, us] = [await mk('mgra', a.id), await mk('cb', b.id), await mk('student', a.id)]
      const [dept] = await tx.select().from(departments).limit(1)
      const [cash] = await tx.select().from(lookups).where(eq(lookups.value, 'Cash'))
      const mgrA: Actor = { userId: ua.id, role: 'branch_manager', branchId: a.id }
      const counselorA: Actor = { ...mgrA, role: 'counselor' }
      const counselorB: Actor = { userId: ub.id, role: 'counselor', branchId: b.id }
      await applyTenant(tx, mgrA)

      const reg = await createRegistration(tx, counselorA, { person: { firstName: 'Moving', lastName: 'Student', phone: '9811100001' }, departmentId: dept.id, totalFee: 3000000, enrollmentDate: '2026-07-01' })
      await recordPayment(tx, counselorA, { registrationId: reg.id, amount: 1000000, modeId: cash.id, nextInstallmentDate: '2026-11-01', nextInstallmentAmount: 1000000 })
      const batch = await createBatch(tx, mgrA, { name: 'Transfer batch', departmentId: dept.id, capacity: 5 })
      await addBatchMember(tx, mgrA, batch.id, reg.id)
      await tx.execute(sql`update persons set user_id = ${us.id} where id = ${reg.personId}`)

      await throws(tx, 'a counselor cannot ask for a transfer', () => requestTransfer(tx, counselorA, { registrationId: reg.id, toBranchId: b.id, reason: 'Moving house' }), /Forbidden/)
      await throws(tx, 'not to its own branch', () => requestTransfer(tx, mgrA, { registrationId: reg.id, toBranchId: a.id, reason: 'Moving house' }), /already in that branch/)
      const t = await requestTransfer(tx, mgrA, { registrationId: reg.id, toBranchId: b.id, reason: 'Family moved to Phagwara' })
      await throws(tx, 'one open transfer at a time', () => requestTransfer(tx, mgrA, { registrationId: reg.id, toBranchId: b.id, reason: 'Again please' }), /already waiting/)
      await throws(tx, 'the old branch cannot accept or reject its own request', () => rejectTransfer(tx, mgrA, t.id, 'not this one'), /moving to/)
      const listed = await listTransfers(tx, mgrA)
      check('Mohali sees it going out, waiting, with the balance', listed.some((x) => x.id === t.id && x.direction === 'out' && x.status === 'pending' && x.balance === 2000000))

      // Phagwara accepts (the accept runs on a connection that sees both branches)
      await applyTenant(tx, counselorB)
      check('Phagwara sees it coming in', (await listTransfers(tx, counselorB)).some((x) => x.id === t.id && x.direction === 'in'))
      await tx.execute(sql`select set_config('app.is_super', 'true', true)`)
      const done = await acceptTransferIn(tx, counselorB, t.id, null)
      check('new registration numbered in Phagwara', /^REG-\d{4}-TRB-\d{4}$/.test(done.regNo), done.regNo)
      const nb = await getBalance(tx, done.registrationId), ob = await getBalance(tx, reg.id)
      check('the balance carries over exactly: 30,000 total, 10,000 paid, 20,000 due', nb.charged === 3000000 && nb.paid === 1000000 && nb.balance === 2000000, JSON.stringify(nb))
      check('the old registration owes nothing more and still shows only what was paid there', ob.balance === 0 && ob.paid === 1000000, JSON.stringify(ob))
      const [old] = (await tx.execute<{ status: string }>(sql`select status::text from registrations where id = ${reg.id}`)).rows
      check('the old registration is TRANSFERRED', old.status === 'transferred')
      const inst = (await tx.execute<{ registration_id: string; status: string }>(sql`select registration_id, status::text from installments where registration_id in (${reg.id}, ${done.registrationId}) and due_date = '2026-11-01'`)).rows
      check('the coming installment moved', inst.some((i) => i.registration_id === done.registrationId && i.status === 'scheduled') && inst.some((i) => i.registration_id === reg.id && i.status === 'cancelled'))
      const [nr] = (await tx.execute<{ branch_id: string; person_id: string; total_fee: number; enrollment_date: string }>(sql`select branch_id, person_id, total_fee, enrollment_date::text from registrations where id = ${done.registrationId}`)).rows
      const [np] = (await tx.execute<{ branch_id: string; user_id: string | null; first_name: string }>(sql`select branch_id, user_id, first_name from persons where id = ${nr.person_id}`)).rows
      check('a copy of the person in Phagwara, with the login', np.branch_id === b.id && np.user_id === us.id && np.first_name === 'Moving')
      check('same enrolment date, total fee = charges', nr.enrollment_date === '2026-07-01' && nr.total_fee === 3000000)
      const [u] = (await tx.execute<{ branch_id: string }>(sql`select branch_id from users where id = ${us.id}`)).rows
      check('the student login now belongs to Phagwara', u.branch_id === b.id)
      const [bm] = (await tx.execute<{ n: number }>(sql`select count(*)::int as n from batch_members where registration_id = ${reg.id}`)).rows
      check('left the Mohali batch', bm.n === 0)
      await throws(tx, 'cannot accept twice', () => acceptTransferIn(tx, counselorB, t.id, null), /already accepted/)

      // a second student: turned down, then another request cancelled
      await applyTenant(tx, mgrA)
      const r2 = await createRegistration(tx, counselorA, { person: { firstName: 'Staying', phone: '9811100002' }, departmentId: dept.id, totalFee: 100000, enrollmentDate: '2026-07-01' })
      const t2 = await requestTransfer(tx, mgrA, { registrationId: r2.id, toBranchId: b.id, reason: 'Wants evening batch' })
      await applyTenant(tx, counselorB)
      await throws(tx, 'turning down needs a reason', () => rejectTransfer(tx, counselorB, t2.id, ''), /why/)
      await rejectTransfer(tx, counselorB, t2.id, 'No evening seats')
      await applyTenant(tx, mgrA)
      const [s2] = (await tx.execute<{ status: string }>(sql`select status::text from registrations where id = ${r2.id}`)).rows
      check('turned down: the student stays active in Mohali', s2.status === 'active')
      const t3 = await requestTransfer(tx, mgrA, { registrationId: r2.id, toBranchId: b.id, reason: 'Asking again later' })
      await cancelTransfer(tx, mgrA, t3.id)
      check('Mohali can cancel while it waits', (await listTransfers(tx, mgrA)).find((x) => x.id === t3.id)?.status === 'cancelled')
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
