// The leave chain and employees under head office, against the local dev DB in ONE rolled-back transaction.
// Leave chain: a leave needs "allow" from the branch's Counselor and Academic Manager before HR may approve; a "not
// allow" stops it; the one on leave never sees the chain; a role with nobody else is skipped.
// Under head office: only head office switches it, decides the person's leaves and corrections, and runs their payroll
// (a payroll of its own); HR sees neither their salary nor their payslips.
// Run: npx dotenv -e .env.local -- tsx --conditions react-server scripts/hr-chain-test.ts
import { eq, sql } from 'drizzle-orm'
import { db, pool } from '../lib/db/client'
import { branches, hrEmployees, hrLeaveRecommendations, hrPayslips, hrSettings, userRoles, users } from '../lib/db/schema'
import { applyTenant, type Actor, type Tx } from '../lib/db/withTenant'
import { decideCorrection, requestCorrection } from '../modules/hr/corrections'
import { listEmployees, setHeadOffice } from '../modules/hr/employees'
import { listUsers } from '../modules/users/service'
import { applyLeave, decideLeave, leavesToRecommend, listLeaves, recommendLeave } from '../modules/hr/leaves'
import { listSalaries, lockPayroll, myPayslips, payrollMonth, preparePayroll, saveSalary } from '../modules/hr/payroll'

if (!/127\.0\.0\.1:5544|localhost:5544/.test(process.env.DATABASE_URL ?? '')) throw new Error('Refusing to run: DATABASE_URL is not the local dev database (127.0.0.1:5544)')
process.env.MESSAGES = 'off'

class Rollback extends Error {}
let failed = 0
const check = (n: string, ok: boolean, x = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x ? ' - ' + x : ''}`); if (!ok) failed++ }
async function throws(tx: Tx, name: string, fn: () => Promise<unknown>, match?: RegExp) {
  await tx.execute(sql`savepoint sp`)
  try { await fn(); check(name, false, 'expected error') }
  catch (e) {
    await tx.execute(sql`rollback to savepoint sp`)
    const msg = String(e) + ' ' + String((e as { cause?: unknown }).cause ?? '')
    check(name, !match || match.test(msg), match ? msg.slice(0, 140).replace(/\s+/g, ' ') : '')
  }
}
const as = async (tx: Tx, a: Actor) => { await tx.execute(sql`reset role`); await applyTenant(tx, a) }

async function main() {
  // days far ahead (2031) so nothing real is in the way; a Monday-to-Wednesday leave
  const mon = '2031-03-03', wed = '2031-03-05', fri = '2031-03-07'
  try {
    await db.transaction(async (tx) => {
      const [a] = await tx.insert(branches).values({ code: 'HRCA', name: 'HR Test Chain A' }).returning()
      const mk = async (name: string, role: string, branchId: string | null = a.id) => {
        const [u] = await tx.insert(users).values({ branchId, name: `HR Test ${name}`, email: `hr-chain-test-${name.toLowerCase()}@test.invalid`, passwordHash: 'x' }).returning()
        await tx.insert(userRoles).values({ userId: u.id, role })
        return u
      }
      const uE = await mk('Emp', 'employee'), uE2 = await mk('Boss', 'employee'), uC = await mk('Couns', 'counselor'), uAM = await mk('Acad', 'academic_manager'), uH = await mk('Hr', 'hr'), uS = await mk('Head', 'super_admin', null)
      const emp: Actor = { userId: uE.id, role: 'employee', branchId: a.id }
      const boss: Actor = { userId: uE2.id, role: 'employee', branchId: a.id }
      const couns: Actor = { userId: uC.id, role: 'counselor', branchId: a.id }
      const acad: Actor = { userId: uAM.id, role: 'academic_manager', branchId: a.id }
      const hr: Actor = { userId: uH.id, role: 'hr', branchId: a.id }
      const head: Actor = { userId: uS.id, role: 'super_admin', branchId: a.id }
      for (const [u, code] of [[uE, 'E'], [uE2, 'B'], [uC, 'C'], [uAM, 'AM'], [uH, 'H']] as const) {
        await tx.insert(hrEmployees).values({ userId: u.id, branchId: a.id, empCode: `HRTC-${code}`, joiningDate: '2025-01-01' })
          .onConflictDoUpdate({ target: hrEmployees.userId, set: { empCode: `HRTC-${code}`, joiningDate: '2025-01-01' } })
      }
      await tx.insert(hrSettings).values({ branchId: a.id, weeklyOff: [0], paidLeavesYear: 12, leaveRecommenders: ['counselor', 'academic_manager'] })
        .onConflictDoUpdate({ target: hrSettings.branchId, set: { leaveRecommenders: ['counselor', 'academic_manager'] } })

      // ---- the chain --------------------------------------------------------------------------------------------
      await as(tx, emp)
      const { id: leaveId } = await applyLeave(tx, emp, { fromDay: mon, toDay: wed, kind: 'paid', reason: 'HR Test: family function' })
      await as(tx, hr)
      let l = (await listLeaves(tx, hr, { status: 'pending' })).find((x) => x.id === leaveId)!
      check('the leave needs Counselor and Academic Manager', l.chain.map((c) => c.role).join() === 'counselor,academic_manager' && l.chain.every((c) => c.decision === null))
      await throws(tx, 'HR cannot approve before the chain allows', () => decideLeave(tx, hr, leaveId, true), /Waiting for .*Counselor.* and .*Academic/)

      await as(tx, couns)
      const forC = await leavesToRecommend(tx)
      check('the counselor (no Leaves tick) is shown the leave to give their word', forC.some((x) => x.leaveId === leaveId && x.role === 'counselor' && x.name === 'HR Test Emp'))
      await recommendLeave(tx, couns, { leaveId, role: 'counselor', allow: true })
      await throws(tx, 'nobody answers for a role they do not hold', () => recommendLeave(tx, couns, { leaveId, role: 'academic_manager', allow: true }), /not waiting for your word/)
      await as(tx, acad)
      await throws(tx, '"not allow" needs a reason', () => recommendLeave(tx, acad, { leaveId, role: 'academic_manager', allow: false }), /why/)
      await recommendLeave(tx, acad, { leaveId, role: 'academic_manager', allow: false, note: 'HR Test: exams that week' })
      await as(tx, hr)
      await throws(tx, 'a "not allow" stops HR approving', () => decideLeave(tx, hr, leaveId, true), /has not allowed/)
      l = (await listLeaves(tx, hr, { status: 'pending' })).find((x) => x.id === leaveId)!
      check('HR sees each word with who and why', l.chain.find((c) => c.role === 'academic_manager')?.note === 'HR Test: exams that week' && l.chain.find((c) => c.role === 'counselor')?.by === 'HR Test Couns')
      await as(tx, acad)
      await recommendLeave(tx, acad, { leaveId, role: 'academic_manager', allow: true, note: 'swapped duty' })
      await as(tx, emp)
      check('the one on leave never sees the chain', (await listLeaves(tx, emp, {})).find((x) => x.id === leaveId)?.chain.length === 0
        && (await tx.select().from(hrLeaveRecommendations).where(eq(hrLeaveRecommendations.leaveId, leaveId))).length === 0)
      await as(tx, hr)
      await decideLeave(tx, hr, leaveId, true)
      check('once both allowed, HR approves', (await listLeaves(tx, hr, {})).find((x) => x.id === leaveId)?.status === 'approved')
      await as(tx, couns)
      check('a decided leave leaves the counselor’s list', !(await leavesToRecommend(tx)).some((x) => x.leaveId === leaveId))

      await as(tx, couns)
      const own = await applyLeave(tx, couns, { fromDay: fri, toDay: fri, kind: 'paid', reason: 'HR Test: own leave' })
      await as(tx, hr)
      check('the counselor’s own leave skips the counselor step (nobody else holds it)', (await listLeaves(tx, hr, { status: 'pending' })).find((x) => x.id === own.id)?.chain.map((c) => c.role).join() === 'academic_manager')

      // ---- under head office ------------------------------------------------------------------------------------
      await throws(tx, 'HR cannot take someone under head office', () => setHeadOffice(tx, hr, uE2.id, true), /Only head office/)
      await throws(tx, '…not even writing the column (trigger)', () => tx.update(hrEmployees).set({ headOffice: true }).where(eq(hrEmployees.userId, uE2.id)), /Only head office/)
      await as(tx, head)
      await setHeadOffice(tx, head, uE2.id, true)
      await as(tx, boss)
      const bl = await applyLeave(tx, boss, { fromDay: fri, toDay: fri, kind: 'paid', reason: 'HR Test: head office person' })
      await as(tx, hr)
      const blRow = (await listLeaves(tx, hr, { status: 'pending' })).find((x) => x.id === bl.id)
      check('under admin: HR does not see their leave at all', !blRow)
      check('…nor them in the employee list', !(await listEmployees(tx, hr, {})).some((x) => x.userId === uE2.id))
      check('…nor in Users & Staff', !(await listUsers(tx, hr)).some((x) => x.id === uE2.id))
      await throws(tx, 'HR cannot decide it', () => decideLeave(tx, hr, bl.id, true), /head office decides|not found/i)
      await as(tx, head)
      check('head office sees it, marked core, with no chain', (await listLeaves(tx, head, { status: 'pending' })).some((x) => x.id === bl.id && x.headOffice && x.chain.length === 0))
      await as(tx, boss)
      check('the employee still sees their own leave', (await tx.execute(sql`select 1 from hr_leaves where id = ${bl.id}`)).rows.length === 1)
      await as(tx, head)
      await decideLeave(tx, head, bl.id, true)
      await as(tx, boss)
      const corr = await requestCorrection(tx, boss, { day: '2026-11-02', checkIn: '09:00', checkOut: '18:00', reason: 'HR Test: forgot to tap' })
      await as(tx, hr)
      await throws(tx, 'HR cannot decide their correction', () => decideCorrection(tx, hr, { id: (corr as { id: string }).id, approve: true }), /head office decides|not found/i)

      // their pay: head office's alone
      await as(tx, head)
      await saveSalary(tx, head, { userId: uE2.id, basic: 50000, hra: 0, allowances: 0, pf: 0, esi: 0, profTax: 0, tds: 0 })
      await saveSalary(tx, head, { userId: uE.id, basic: 20000, hra: 0, allowances: 0, pf: 0, esi: 0, profTax: 0, tds: 0 })
      await as(tx, hr)
      check('HR’s salary list leaves them out', !(await listSalaries(tx, hr)).some((s) => s.userId === uE2.id))
      await throws(tx, 'HR cannot set their salary', () => saveSalary(tx, hr, { userId: uE2.id, basic: 1, hra: 0, allowances: 0, pf: 0, esi: 0, profTax: 0, tds: 0 }), /head office|not found/i)
      await throws(tx, 'HR cannot open the head-office payroll', () => payrollMonth(tx, hr, { month: '2026-10', scope: 'head' }), /head office/)
      const br = await preparePayroll(tx, hr, { month: '2026-10' })
      const bm = await payrollMonth(tx, hr, { month: '2026-10' })
      check('the branch payroll has the branch staff, not them', br.payslips === 1 && bm.slips.every((s) => s.userId !== uE2.id) && !bm.noSalary.some((x) => x.userId === uE2.id))
      await as(tx, head)
      const hp = await preparePayroll(tx, head, { month: '2026-10', scope: 'head' })
      const hm = await payrollMonth(tx, head, { month: '2026-10', scope: 'head' })
      check('head office’s own payroll has only them', hp.payslips === 1 && hm.slips[0]?.userId === uE2.id && hm.slips[0].head)
      await lockPayroll(tx, head, hm.run!.id)
      await as(tx, hr)
      check('HR cannot read their payslip (RLS)', (await tx.select().from(hrPayslips).where(eq(hrPayslips.userId, uE2.id))).length === 0)
      await as(tx, boss)
      check('they see their own payslip once locked', (await myPayslips(tx, boss)).length === 1)

      throw new Rollback()
    })
  } catch (e) {
    if (!(e instanceof Rollback)) { console.error(e); failed++ }
  }
  await pool.end()
  console.log(failed ? `\n${failed} FAILED` : '\nall checks passed (rolled back)')
  process.exit(failed ? 1 : 0)
}
main()
