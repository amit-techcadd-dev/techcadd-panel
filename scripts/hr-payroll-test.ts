// Payroll against the real (local dev) DB, in ONE rolled-back transaction: salaries, the days that cost pay (absent,
// half / short days, unpaid leave, a paid half-day leave with no work, late days, before joining), grace minutes, the
// money, adjusting a draft, locking (released payslips: each employee sees only their own), unlocking, and who may
// do what (HR prepares, accounts locks, head office unlocks, another branch sees nothing, an employee no salaries).
// Run: npx dotenv -e .env.local -- tsx --conditions react-server scripts/hr-payroll-test.ts
import { and, eq, isNull, sql } from 'drizzle-orm'
import { db, pool } from '../lib/db/client'
import { branches, hrAttendance, hrEmployees, hrLeaves, hrLeaveTypes, hrSalaries, hrSettings, users } from '../lib/db/schema'
import { applyTenant, type Actor, type Tx } from '../lib/db/withTenant'
import { autoPayroll, adjustPayslip, deletePayroll, getPayslip, listSalaries, lockPayroll, myPayslips, payOf, payrollMonth, payrollSheet, payslipArt, payslipDesign, preparePayroll, lateCutDays, lateRuleFor, saveLateRules, savePayrollRules, savePayslipCompany, saveSalary, setPayslipStamp, unlockPayroll } from '../modules/hr/payroll'
import { payslipPdf } from '../lib/payslip-pdf'
import { writeFileSync } from 'node:fs'
import { dayInfo } from '../modules/hr/days'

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

// February 2026: 28 days, the 1st is a Sunday (Sundays 1, 8, 15, 22 are the weekly off)
const MONTH = '2026-02'
const d = (n: number) => `${MONTH}-${String(n).padStart(2, '0')}`

async function main() {
  // the grace minutes, in the day maths alone
  const shift = { start: '09:00', end: '18:00' }
  check('grace 10: 09:08 is on time', dayInfo({ day: d(2), today: '2026-11-24', rec: { checkIn: '09:08:00', checkOut: '18:00:00' }, shift, weeklyOff: [0], graceMins: 10 }).timing.lateMins === 0)
  check('grace 10: 09:15 is 15 minutes late (the whole delay)', dayInfo({ day: d(2), today: '2026-11-24', rec: { checkIn: '09:15:00', checkOut: '18:00:00' }, shift, weeklyOff: [0], graceMins: 10 }).timing.lateMins === 15)
  check('no grace: 09:01 is late', dayInfo({ day: d(2), today: '2026-11-24', rec: { checkIn: '09:01:00', checkOut: '18:00:00' }, shift, weeklyOff: [0] }).timing.lateMins === 1)

  try {
    await db.transaction(async (tx) => {
      const [a] = await tx.insert(branches).values({ code: 'HRPA', name: 'HR Test Payroll A' }).returning()
      const [b] = await tx.insert(branches).values({ code: 'HRPB', name: 'HR Test Payroll B' }).returning()
      const mk = async (branchId: string | null, name: string) => (await tx.insert(users).values({ branchId, name: `HR Test ${name}`, email: `hr-pay-test-${name.toLowerCase()}@test.invalid`, passwordHash: 'x' }).returning())[0]
      const uHr = await mk(a.id, 'Hr'), uAcc = await mk(a.id, 'Acc'), uE1 = await mk(a.id, 'Emp1'), uE2 = await mk(a.id, 'Emp2'), uE3 = await mk(a.id, 'Emp3'), uB = await mk(b.id, 'MgrB'), uHead = await mk(null, 'Head')
      const hr: Actor = { userId: uHr.id, role: 'hr', branchId: a.id }
      const acc: Actor = { userId: uAcc.id, role: 'accountant', branchId: a.id }
      const e1: Actor = { userId: uE1.id, role: 'employee', branchId: a.id }
      const e2: Actor = { userId: uE2.id, role: 'employee', branchId: a.id }
      const mgrB: Actor = { userId: uB.id, role: 'branch_manager', branchId: b.id }
      const head: Actor = { userId: uHead.id, role: 'super_admin', branchId: null }
      await tx.insert(hrEmployees).values([
        { userId: uHr.id, branchId: a.id, empCode: 'HRTP-HR', joiningDate: '2025-01-01' },
        { userId: uAcc.id, branchId: a.id, empCode: 'HRTP-ACC', joiningDate: '2025-01-01' },
        { userId: uE1.id, branchId: a.id, empCode: 'HRTP-E1', joiningDate: '2026-01-01', designation: 'Trainer' },
        { userId: uE2.id, branchId: a.id, empCode: 'HRTP-E2', joiningDate: '2026-01-01' },
        { userId: uE3.id, branchId: a.id, empCode: 'HRTP-E3', joiningDate: d(15) },
        { userId: uB.id, branchId: b.id, empCode: 'HRTP-B', joiningDate: '2025-01-01' },
      ])
      await tx.insert(hrSettings).values({ branchId: a.id, weeklyOff: [0], paidLeavesYear: 12, graceMins: 10 })
      const sundays = new Set([1, 8, 15, 22])
      const work = Array.from({ length: 28 }, (_, i) => i + 1).filter((n) => !sundays.has(n))
      // E1: Full Days, except 2 absent, 3 half day, 4 short day, 5 unpaid leave, 6 paid half-day leave and no work,
      // 9 / 10 / 11 late by 30 minutes (Full Days), 12 in at 09:08 (inside the grace: on time)
      const special: Record<number, [string, string] | null> = { 2: null, 3: ['09:00:00', '14:00:00'], 4: ['09:00:00', '11:00:00'], 5: null, 6: null, 9: ['09:30:00', '18:30:00'], 10: ['09:30:00', '18:30:00'], 11: ['09:30:00', '18:30:00'], 12: ['09:08:00', '18:00:00'] }
      const recs = (userId: string, days: number[], times: (n: number) => [string, string] | null) => days.map((n) => ({ n, t: times(n) })).filter((x) => x.t)
        .map((x) => ({ userId, branchId: a.id, day: d(x.n), checkIn: x.t![0], checkOut: x.t![1], inSource: 'manual', outSource: 'manual' }))
      await tx.insert(hrAttendance).values([
        ...recs(uE1.id, work, (n) => (n in special ? special[n] : ['09:00:00', '18:00:00'])),
        ...recs(uE2.id, work, () => ['09:05:00', '18:00:00']),
        ...recs(uE3.id, work.filter((n) => n >= 15), () => ['09:00:00', '18:00:00']),
      ])
      const [unpaid] = await tx.select().from(hrLeaveTypes).where(and(isNull(hrLeaveTypes.branchId), eq(hrLeaveTypes.key, 'unpaid')))
      const [casual] = await tx.select().from(hrLeaveTypes).where(and(isNull(hrLeaveTypes.branchId), eq(hrLeaveTypes.key, 'casual')))
      await tx.insert(hrLeaves).values([
        { userId: uE1.id, branchId: a.id, fromDay: d(5), toDay: d(5), kind: 'unpaid', leaveTypeId: unpaid.id, days: 1, reason: 'test', status: 'approved' },
        { userId: uE1.id, branchId: a.id, fromDay: d(6), toDay: d(6), halfDay: true, kind: 'paid', leaveTypeId: casual.id, days: 0.5, reason: 'test', status: 'approved' },
      ])

      // ---- salaries ---------------------------------------------------------------------------------------------
      await as(tx, hr)
      await saveSalary(tx, hr, { userId: uE1.id, basic: 20000, hra: 8000, allowances: 2000, pf: 1800, esi: 0, profTax: 200, tds: 0 })
      await saveSalary(tx, hr, { userId: uE2.id, basic: 14000, hra: 0, allowances: 0, pf: 0, esi: 0, profTax: 0, tds: 0 })
      await saveSalary(tx, hr, { userId: uE3.id, basic: 28000, hra: 0, allowances: 0, pf: 0, esi: 0, profTax: 0, tds: 0 })
      await throws(tx, 'deductions above the salary are refused', () => saveSalary(tx, hr, { userId: uE2.id, basic: 1000, hra: 0, allowances: 0, pf: 2000, esi: 0, profTax: 0, tds: 0 }), /more than the salary/)
      await throws(tx, 'a salary for someone of another branch is refused', () => saveSalary(tx, hr, { userId: uB.id, basic: 1000, hra: 0, allowances: 0, pf: 0, esi: 0, profTax: 0, tds: 0 }), /not found/i)
      const sal = await listSalaries(tx, hr)
      check('HR sees the branch’s salaries (gross ₹30,000 for Emp1)', sal.find((s) => s.userId === uE1.id)?.salary?.gross === 3_000_000)
      check('HR and Acc have no salary: listed with none', sal.filter((s) => !s.salary).length === 2)
      await savePayrollRules(tx, hr, { payDays: 'calendar', latesPerHalfDay: 3 })

      await as(tx, e1)
      await throws(tx, 'an employee cannot open the salaries', () => listSalaries(tx, e1), /forbidden/i)
      const ownSal = await tx.select().from(hrSalaries)
      check('an employee reads only their own salary row (RLS)', ownSal.length === 1 && ownSal[0].userId === uE1.id)

      // ---- the draft --------------------------------------------------------------------------------------------
      await as(tx, hr)
      await throws(tx, 'a future month is refused', () => preparePayroll(tx, hr, { month: '2099-01' }), /not come yet/)
      const prep = await preparePayroll(tx, hr, { month: MONTH })
      check('the draft has the 3 employees with a salary', prep.payslips === 3, String(prep.payslips))
      let m = await payrollMonth(tx, hr, { month: MONTH })
      const s1 = m.slips.find((s) => s.userId === uE1.id)!
      check('Emp1: absent 1.5 (the 2nd, half of the 6th)', Number(s1.absentDays) === 1.5, String(s1.absentDays))
      check('Emp1: 1 half day, 1 short day, 1 unpaid leave day, 0.5 paid leave', s1.halfDays === 1 && s1.shortDays === 1 && Number(s1.unpaidLeaveDays) === 1 && Number(s1.paidLeaveDays) === 0.5)
      check('Emp1: 3 late days (09:08 is inside the grace), half a day lost for them', s1.lateDays === 3 && Number(s1.lateLopDays) === 0.5, `${s1.lateDays} / ${s1.lateLopDays}`)
      check('Emp1: loss of pay 4.5 days, paid 23.5 of 28', Number(s1.lopDays) === 4.5 && Number(s1.paidDays) === 23.5, `${s1.lopDays} / ${s1.paidDays}`)
      const earned = Math.round(2_000_000 * 23.5 / 28) + Math.round(800_000 * 23.5 / 28) + Math.round(200_000 * 23.5 / 28)
      check('Emp1: earned = each part × 23.5 / 28; net = earned − PF − PT', s1.earned === earned && s1.netPay === earned - 180_000 - 20_000, `${s1.earned} / ${s1.netPay}`)
      const s2 = m.slips.find((s) => s.userId === uE2.id)!
      check('Emp2: in at 09:05 every day (grace 10): full pay, no late days', Number(s2.paidDays) === 28 && s2.lateDays === 0 && s2.netPay === 1_400_000, `${s2.paidDays} / ${s2.netPay}`)
      const s3 = m.slips.find((s) => s.userId === uE3.id)!
      check('Emp3: joined on the 15th: 14 days not paid, half the salary', s3.notEmployedDays === 14 && Number(s3.paidDays) === 14 && s3.netPay === 1_400_000, `${s3.notEmployedDays} / ${s3.netPay}`)
      check('the ones with no salary are listed', m.noSalary.length === 2)

      await throws(tx, 'a bonus without a note is refused', () => adjustPayslip(tx, hr, { id: s2.id, bonus: 500, otherDeduction: 0 }), /note/)
      await adjustPayslip(tx, hr, { id: s2.id, bonus: 500, otherDeduction: 1000, note: 'Diwali bonus, advance returned' })
      await throws(tx, 'a deduction above the pay is refused', () => adjustPayslip(tx, hr, { id: s3.id, bonus: 0, otherDeduction: 100000, note: 'x' }), /more than the pay/)
      await preparePayroll(tx, hr, { month: MONTH })
      m = await payrollMonth(tx, hr, { month: MONTH })
      const s2b = m.slips.find((s) => s.userId === uE2.id)!
      check('working it out again keeps the bonus, deduction and note', s2b.bonus === 50_000 && s2b.otherDeduction === 100_000 && s2b.netPay === 1_400_000 - 50_000 && s2b.adjustNote === 'Diwali bonus, advance returned', String(s2b.netPay))
      // ---- late rules (0145): ranges of minutes late, for everyone or picked employees -------------------------------
      const everyone = { fromMins: 1, toMins: 20, deduct: false, cut: 'half_day' as const, cutMinutes: null, userIds: [] as string[] }
      check('a rule for the person wins over an everyone rule', lateRuleFor([{ ...everyone, toMins: 60, deduct: true, cut: 'minutes', cutMinutes: 15 }, { ...everyone, fromMins: 21, toMins: 60, deduct: true, cut: 'half_day', userIds: [uE1.id] }], uE1.id, 30)?.cut === 'half_day')
      check('cuts: half day 0.5, full day 1, 15 minutes of a 9-hour shift, the minutes late, no deduction 0',
        lateCutDays({ ...everyone, deduct: true }, 30, 540) === 0.5 && lateCutDays({ ...everyone, deduct: true, cut: 'full_day' }, 30, 540) === 1
        && lateCutDays({ ...everyone, deduct: true, cut: 'minutes', cutMinutes: 15 }, 30, 540) === 15 / 540 && lateCutDays({ ...everyone, deduct: true, cut: 'late_minutes' }, 54, 540) === 0.1 && lateCutDays(everyone, 30, 540) === 0)
      await as(tx, e1)
      await throws(tx, 'an employee cannot set late rules', () => saveLateRules(tx, e1, { rules: [everyone] }), /Forbidden/)
      await as(tx, hr)
      await throws(tx, 'two rules for the same people may not overlap', () => saveLateRules(tx, hr, { rules: [everyone, { ...everyone, fromMins: 15, toMins: 40 }] }), /cover the same minutes/)
      await throws(tx, 'a rule cannot name someone of another branch', () => saveLateRules(tx, hr, { rules: [{ ...everyone, userIds: [uB.id] }] }), /not an employee of this branch/)
      await throws(tx, 'cutting minutes needs how many', () => saveLateRules(tx, hr, { rules: [{ ...everyone, deduct: true, cut: 'minutes' }] }), /how many minutes/)
      await saveLateRules(tx, hr, { rules: [everyone, { fromMins: 21, toMins: 45, deduct: true, cut: 'minutes', cutMinutes: 15, userIds: [] }] })
      await preparePayroll(tx, hr, { month: MONTH })
      let r1 = (await payrollMonth(tx, hr, { month: MONTH })).slips.find((x) => x.userId === uE1.id)!
      check('rules replace "every 3 late days": 3 days 30 min late × 15 minutes’ pay = 0.08 day', Number(r1.lateLopDays) === 0.08 && Number(r1.paidDays) === 23.92, `${r1.lateLopDays} / ${r1.paidDays}`)
      await saveLateRules(tx, hr, { rules: [everyone, { fromMins: 21, toMins: 45, deduct: true, cut: 'minutes', cutMinutes: 15, userIds: [] }, { fromMins: 21, toMins: 60, deduct: true, cut: 'half_day', cutMinutes: null, userIds: [uE1.id] }] })
      await preparePayroll(tx, hr, { month: MONTH })
      r1 = (await payrollMonth(tx, hr, { month: MONTH })).slips.find((x) => x.userId === uE1.id)!
      check('a rule only for Emp1 (21-60 min: half a day): 3 late days cost 1.5 days', Number(r1.lateLopDays) === 1.5, String(r1.lateLopDays))
      await saveLateRules(tx, hr, { rules: [] })
      await preparePayroll(tx, hr, { month: MONTH })
      r1 = (await payrollMonth(tx, hr, { month: MONTH })).slips.find((x) => x.userId === uE1.id)!
      check('no rules again: back to every 3 late days = half a day', Number(r1.lateLopDays) === 0.5 && Number(r1.paidDays) === 23.5)
      const sheet = await payrollSheet(tx, hr, { month: MONTH })
      check('the CSV sheet has a line per payslip', sheet.csv.split('\r\n').length === 4)

      await as(tx, e1)
      check('before locking, an employee sees no payslip', (await myPayslips(tx, e1)).length === 0 && (await getPayslip(tx, e1, s1.id)) === null)

      // ---- locking ----------------------------------------------------------------------------------------------
      await as(tx, hr)
      await throws(tx, 'HR (prepares) cannot lock', () => lockPayroll(tx, hr, m.run!.id), /forbidden/i)
      await as(tx, acc)
      await lockPayroll(tx, acc, m.run!.id)
      await as(tx, hr)
      await throws(tx, 'a locked month cannot be adjusted', () => adjustPayslip(tx, hr, { id: s2.id, bonus: 0, otherDeduction: 0 }), /locked/)
      await throws(tx, 'a locked month cannot be worked out again', () => preparePayroll(tx, hr, { month: MONTH }), /locked/)
      await throws(tx, 'a locked month cannot be deleted', () => deletePayroll(tx, hr, m.run!.id), /locked/)
      await as(tx, e1)
      const mine = await myPayslips(tx, e1)
      check('after locking, Emp1 sees their payslip', mine.length === 1 && mine[0].id === s1.id)
      check('…and can open it', (await getPayslip(tx, e1, s1.id))?.netPay === s1.netPay)
      check('…but not Emp2’s', (await getPayslip(tx, e1, s2.id).catch(() => null)) === null)
      await as(tx, e2)
      check('Emp2 sees only their own', (await myPayslips(tx, e2)).map((x) => x.id).join() === s2.id)

      // ---- another branch, head office --------------------------------------------------------------------------
      await as(tx, mgrB)
      const mb = await payrollMonth(tx, mgrB, { month: MONTH })
      check('another branch’s manager sees no payroll of branch A', !mb.run && mb.slips.length === 0)
      check('…and cannot open its payslips', (await getPayslip(tx, mgrB, s1.id)) === null)
      await throws(tx, 'a branch manager cannot unlock (head office)', () => unlockPayroll(tx, mgrB, m.run!.id, 'fix it'), /forbidden/i)
      await as(tx, head)
      await throws(tx, 'unlocking needs a reason', () => unlockPayroll(tx, head, m.run!.id, ''), /why/)
      await unlockPayroll(tx, head, m.run!.id, 'wrong bonus')
      await as(tx, e1)
      check('unlocked: the payslip is taken back from the employee', (await myPayslips(tx, e1)).length === 0)
      await as(tx, hr)
      await deletePayroll(tx, hr, m.run!.id)
      check('a draft can be deleted', !(await payrollMonth(tx, hr, { month: MONTH })).run)

      // ---- the salary slip as head office lays it out: conveyance, fuel, mode; letterhead and stamp ---------------
      await saveSalary(tx, hr, { userId: uE2.id, basic: 10000, conveyance: 1500, hra: 3000, fuel: 1000, allowances: 0, pf: 0, esi: 0, profTax: 200, tds: 0, payMode: 'cash' })
      const e2s = (await listSalaries(tx, hr)).find((x) => x.userId === uE2.id)!.salary!
      check('conveyance and fuel allowance count in the gross; the mode is kept', e2s.gross === 1_550_000 && e2s.conveyance === 150_000 && e2s.fuel === 100_000 && e2s.payMode === 'cash', JSON.stringify(e2s))
      const half = payOf(e2s, { monthDays: 30, paidDays: 15 }, { bonus: 0, otherDeduction: 0 })
      check('…and are paid for the days worked like the rest', half.earnedConveyance === 75_000 && half.earnedFuel === 50_000 && half.earned === 775_000 && half.netPay === 775_000 - 20_000, JSON.stringify(half))
      await throws(tx, 'an unknown mode is refused', () => saveSalary(tx, hr, { userId: uE2.id, basic: 10000, hra: 0, allowances: 0, pf: 0, esi: 0, profTax: 0, tds: 0, payMode: 'gold' as never }), /how the salary is paid/)
      await preparePayroll(tx, hr, { month: MONTH })
      const slip2 = (await payrollMonth(tx, hr, { month: MONTH })).slips.find((x) => x.userId === uE2.id)!
      check('the slip keeps conveyance, fuel, the mode, the joining date and the place', slip2.earnedConveyance === 150_000 && slip2.earnedFuel === 100_000 && slip2.payMode === 'cash' && !!slip2.location && String(slip2.joiningDate ?? '') !== '', JSON.stringify({ c: slip2.earnedConveyance, f: slip2.earnedFuel, m: slip2.payMode, l: slip2.location, j: slip2.joiningDate }))
      await throws(tx, 'the stamp must be a picture', () => setPayslipStamp(tx, hr, { bytes: Buffer.from('not a picture') }), /PNG or JPG/)
      const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cfc0f01f0005000201a3a3b5150000000049454e44ae426082', 'hex')
      await setPayslipStamp(tx, hr, { bytes: png })
      const des = await payslipDesign(tx, hr)
      check('Payslip design: the branch’s own stamp, the default company’s letterhead', des.hasStamp && des.companyId === null && des.companies.some((c) => c.isDefault))
      await throws(tx, 'a company that is not in the list is refused', () => savePayslipCompany(tx, hr, { companyId: '00000000-0000-0000-0000-000000000000' }), /from the list/)
      await as(tx, e1)
      await throws(tx, 'an employee cannot change the slip design', () => setPayslipStamp(tx, e1, { bytes: null }), /forbidden/i)
      await as(tx, hr)
      const view = (await getPayslip(tx, hr, slip2.id))!
      await tx.execute(sql`reset role`); await tx.execute(sql`set local role techcadd_app`); await tx.execute(sql`select set_config('app.is_super', 'true', true), set_config('app.role', 'system', true)`)
      const art = await payslipArt(tx, view.branchId)
      check('the slip prints on the letterhead with the branch’s stamp', art.letterhead === '/letterhead.jpg' && !!art.stamp?.startsWith('data:image/png'))
      const pdf = await payslipPdf(view, { ...art, stamp: '/letters/stamp-signature.png' })
      check('the salary slip PDF is made', pdf.length > 5000 && Buffer.from(pdf.slice(0, 5)).toString() === '%PDF-')
      if (process.env.SLIP_OUT) writeFileSync(process.env.SLIP_OUT, pdf)

      // ---- the monthly payroll job: once the month has ended, its draft is worked out by itself; once only
      await tx.execute(sql`reset role`)
      await tx.execute(sql`set local role techcadd_app`)
      await tx.execute(sql`select set_config('app.is_super', 'true', true), set_config('app.role', 'system', true), set_config('app.user_id', '', true), set_config('app.branch_id', '', true)`)
      await tx.execute(sql`delete from hr_payslips where run_id in (select id from hr_payroll_runs where branch_id = ${a.id} and month = '2026-03')`).catch(() => {})
      const auto1 = await autoPayroll(tx, '2026-04-02', [a.id])
      await tx.execute(sql`reset role`)
      const runA = (await tx.execute<{ status: string; created_by: string | null; n: number }>(sql`select r.status, r.created_by, (select count(*)::int from hr_payslips s where s.run_id = r.id) as n from hr_payroll_runs r where r.branch_id = ${a.id} and r.month = '2026-03' and r.scope = 'branch'`)).rows[0]
      check('the monthly payroll job works out the ended month’s draft by itself', auto1.month === '2026-03' && auto1.made >= 1 && runA?.status === 'draft' && runA.n > 0 && runA.created_by === null, JSON.stringify(auto1))
      await tx.execute(sql`set local role techcadd_app`)
      const auto2 = await autoPayroll(tx, '2026-04-03', [a.id])
      check('…and leaves it alone the next day (HR checks it, the accountant locks it)', auto2.made === 0 && auto2.skipped >= 1)
      await tx.execute(sql`reset role`)
      throw new Rollback()
    })
  } catch (e) {
    if (!(e instanceof Rollback)) { console.error(e); failed++ }
  }
  await pool.end()
  console.log(failed ? `\n${failed} FAILED` : '\nall passed')
  process.exit(failed ? 1 : 0)
}
main()
