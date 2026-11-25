// HR leaves against the real (local dev) DB, in ONE rolled-back transaction: applying (own / for someone), working
// days only (weekly off and holidays not counted), overlaps, the paid-leave balance, cancel, approve / turn down,
// nobody approving their own, and who sees what (employee, HR, another branch, head office). Plus My HR.
// Run: npx dotenv -e .env.local -- tsx --conditions react-server scripts/hr-leaves-test.ts
import { sql } from 'drizzle-orm'
import { db, pool } from '../lib/db/client'
import { branches, hrEmployees, hrHolidays, hrLeaves, hrSettings, users } from '../lib/db/schema'
import { applyTenant, type Actor, type Tx } from '../lib/db/withTenant'
import { weekday } from '../modules/hr/days'
import { applyLeave, cancelLeave, decideLeave, leaveBalances, leaveEmployees, listLeaves, listLeaveTypes, saveLeaveType, whoIsOff } from '../modules/hr/leaves'
import { myHr } from '../modules/hr/my'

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
const add = (day: string, n: number) => { const d = new Date(`${day}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }

async function main() {
  // a week far in the future (leave year 2031-32, April to March), so nothing real is in the way: Monday..Sunday
  let mon = '2031-06-02'
  while (weekday(mon) !== 1) mon = add(mon, 1)
  const wed = add(mon, 2), sun = add(mon, 6)
  try {
    await db.transaction(async (tx) => {
      const [a] = await tx.insert(branches).values({ code: 'HRLA', name: 'HR Test Leaves A' }).returning()
      const [b] = await tx.insert(branches).values({ code: 'HRLB', name: 'HR Test Leaves B' }).returning()
      const mk = async (branchId: string | null, name: string) => (await tx.insert(users).values({ branchId, name: `HR Test ${name}`, email: `hr-test-${name.toLowerCase()}@test.invalid`, passwordHash: 'x' }).returning())[0]
      const uHr = await mk(a.id, 'Hr'), uE1 = await mk(a.id, 'Emp1'), uE2 = await mk(a.id, 'Emp2'), uB = await mk(b.id, 'MgrB'), uHead = await mk(null, 'Head')
      const hr: Actor = { userId: uHr.id, role: 'hr', branchId: a.id }
      const e1: Actor = { userId: uE1.id, role: 'employee', branchId: a.id }
      const e2: Actor = { userId: uE2.id, role: 'employee', branchId: a.id }
      const mgrB: Actor = { userId: uB.id, role: 'branch_manager', branchId: b.id }
      const head: Actor = { userId: uHead.id, role: 'super_admin', branchId: null }
      await tx.insert(hrEmployees).values([
        { userId: uHr.id, branchId: a.id, empCode: 'HRTL-HR' },
        { userId: uE1.id, branchId: a.id, empCode: 'HRTL-E1', joiningDate: '2030-01-01' },
        { userId: uE2.id, branchId: a.id, empCode: 'HRTL-E2' },
        { userId: uB.id, branchId: b.id, empCode: 'HRTL-B' },
      ])
      await tx.insert(hrSettings).values({ branchId: a.id, weeklyOff: [0], paidLeavesYear: 3 })
      await tx.insert(hrHolidays).values({ branchId: a.id, day: wed, name: 'HR Test Holiday' })

      // ---- applying -----------------------------------------------------------------------------------------------
      await as(tx, e1)
      await throws(tx, 'a paid week (5 working days) over a 3-day allowance is refused, suggesting unpaid', () => applyLeave(tx, e1, { fromDay: mon, toDay: sun, kind: 'paid', reason: 'family trip' }), /Only 3 days of Casual Leave left.*unpaid/)
      const week = await applyLeave(tx, e1, { fromDay: mon, toDay: sun, kind: 'unpaid', reason: 'family trip' })
      check('Sunday (weekly off) and the holiday are not counted: Mon-Sun = 5 days', week.days === 5, String(week.days))
      await throws(tx, 'an overlapping leave is refused', () => applyLeave(tx, e1, { fromDay: add(mon, 1), toDay: add(mon, 1), kind: 'paid', reason: 'again' }), /already has|already have/)
      await throws(tx, 'only the weekly off day: no leave needed', () => applyLeave(tx, e1, { fromDay: add(sun, 7), toDay: add(sun, 7), kind: 'paid', reason: 'sunday' }), /weekly off or holidays/)
      await throws(tx, 'a half day is one day only', () => applyLeave(tx, e1, { fromDay: add(mon, 7), toDay: add(mon, 8), halfDay: true, kind: 'paid', reason: 'half' }), /one day only/)
      await throws(tx, 'a leave across 31 March (the leave year’s end) is refused', () => applyLeave(tx, e1, { fromDay: '2032-03-30', toDay: '2032-04-02', kind: 'unpaid', reason: 'year end' }), /31 March/)
      await throws(tx, 'a reason is needed', () => applyLeave(tx, e1, { fromDay: add(mon, 7), toDay: add(mon, 7), kind: 'paid', reason: 'x' }), /reason/)
      const paid = await applyLeave(tx, e1, { fromDay: add(mon, 7), toDay: add(mon, 7), kind: 'paid', reason: 'doctor visit' })
      const half = await applyLeave(tx, e1, { fromDay: add(mon, 8), toDay: add(mon, 8), halfDay: true, kind: 'paid', reason: 'bank work' })
      check('a half day counts 0.5', half.days === 0.5)
      let bal = (await leaveBalances(tx, e1, 2031))
      check('the employee sees only their own balance: 3 allowed, 1.5 waiting, 1.5 left', bal.length === 1 && bal[0].allowance === 3 && bal[0].pending === 1.5 && bal[0].left === 1.5, JSON.stringify(bal))
      await throws(tx, 'an employee cannot apply for someone else', () => applyLeave(tx, e1, { userId: uE2.id, fromDay: add(mon, 14), toDay: add(mon, 14), kind: 'paid', reason: 'for a colleague' }), /Forbidden/)

      // ---- cancel and decide ----------------------------------------------------------------------------------------
      await cancelLeave(tx, e1, half.id)
      check('cancelling one’s own waiting leave', (await listLeaves(tx, e1, { status: 'cancelled' })).some((l) => l.id === half.id))
      await throws(tx, 'a cancelled leave cannot be cancelled again', () => cancelLeave(tx, e1, half.id), /already cancelled/)
      await throws(tx, 'an employee cannot approve (no tick)', () => decideLeave(tx, e1, paid.id, true), /Forbidden/)

      await as(tx, e2)
      check('another employee sees none of their leaves (list)', (await listLeaves(tx, e2, {})).length === 0)
      check('… nor in the table itself (RLS)', (await tx.select().from(hrLeaves).where(sql`user_id = ${uE1.id}`)).length === 0)
      await throws(tx, 'another employee cannot cancel their leave', () => cancelLeave(tx, e2, paid.id), /not found|Only the person/)

      await as(tx, hr)
      check('HR sees the branch’s leaves', (await listLeaves(tx, hr, { year: 2031 })).filter((l) => l.userId === uE1.id).length === 3)
      await throws(tx, 'turning down needs a reason', () => decideLeave(tx, hr, week.id, false, ''), /why/)
      await decideLeave(tx, hr, paid.id, true, 'ok')
      await decideLeave(tx, hr, week.id, false, 'busy week, sorry')
      const after = await listLeaves(tx, hr, { year: 2031 })
      check('approved and turned down, with who decided', after.find((l) => l.id === paid.id)?.status === 'approved' && after.find((l) => l.id === week.id)?.status === 'rejected' && after.find((l) => l.id === paid.id)?.decidedBy === 'HR Test Hr')
      await throws(tx, 'a decided leave cannot be decided again', () => decideLeave(tx, hr, paid.id, false, 'changed my mind'), /already approved/)
      bal = await leaveBalances(tx, hr, 2031)
      const b1 = bal.find((x) => x.userId === uE1.id)
      check('balance after approval: 1 taken, 0 waiting, 2 left; HR sees the whole branch only', b1?.used === 1 && b1.pending === 0 && b1.left === 2 && bal.length === 3 && !bal.some((x) => x.userId === uB.id), JSON.stringify(b1))
      const own = await applyLeave(tx, hr, { fromDay: add(mon, 21), toDay: add(mon, 21), kind: 'paid', reason: 'my own day off' })
      await throws(tx, 'nobody approves their own leave', () => decideLeave(tx, hr, own.id, true), /their own/)
      const forE2 = await applyLeave(tx, hr, { userId: uE2.id, fromDay: add(mon, 14), toDay: add(mon, 15), kind: 'paid', reason: 'applied by HR' })
      check('HR applies for an employee (applied by HR, waiting)', (await listLeaves(tx, hr, { userId: uE2.id })).some((l) => l.id === forE2.id && !l.appliedBySelf && l.status === 'pending'))
      await throws(tx, 'HR cannot apply for someone of another branch', () => applyLeave(tx, hr, { userId: uB.id, fromDay: add(mon, 14), toDay: add(mon, 14), kind: 'unpaid', reason: 'other branch' }), /no HR profile|another branch/)
      check('the people HR may apply for: the branch’s', (await leaveEmployees(tx, hr)).length === 3)

      // ---- other branch, head office ----------------------------------------------------------------------------------
      await as(tx, mgrB)
      check('another branch sees none of these leaves or balances', (await listLeaves(tx, mgrB, { year: 2031 })).length === 0 && !(await leaveBalances(tx, mgrB, 2031)).some((x) => x.userId === uE1.id))
      await throws(tx, 'another branch cannot decide them', () => decideLeave(tx, mgrB, forE2.id, true), /not found/)
      await as(tx, head)
      check('head office sees every branch’s', (await listLeaves(tx, head, { year: 2031 })).filter((l) => [uE1.id, uE2.id, uHr.id].includes(l.userId)).length === 5)

      // ---- My HR -----------------------------------------------------------------------------------------------------
      await as(tx, e1)
      const me = await myHr(tx, e1, mon.slice(0, 7))
      const dayOf = (d: string) => me?.days.find((x) => x.day === d)
      check('My HR: profile, the month, the holiday and the weekly off', me?.profile.empCode === 'HRTL-E1' && dayOf(wed)?.type === 'Holiday' && dayOf(sun)?.type === 'Weekly Off', `${dayOf(wed)?.type} ${dayOf(sun)?.type}`)
      check('My HR: the approved paid day is a Paid Leave, a future working day is blank', dayOf(add(mon, 7))?.type === 'Paid Leave' && dayOf(add(mon, 9))?.type === '', `${dayOf(add(mon, 7))?.type}`)
      check('My HR: own leaves and balance only', !!me && me.leaves.every((l) => l.userId === uE1.id) && me.balance?.userId === uE1.id && me.balance.left === 2)
      await as(tx, { userId: uHead.id, role: 'employee', branchId: a.id })
      check('My HR without an HR profile: nothing (the page shows the "ask HR" note)', (await myHr(tx, { userId: uHead.id, role: 'employee', branchId: a.id })) === null)

      // ---- leave types --------------------------------------------------------------------------------------------------
      await as(tx, e2)
      const types = await listLeaveTypes(tx, e2)
      const T = (k: string) => types.find((t) => t.key === k)!
      check('every branch has Casual, Sick, Earned and Unpaid Leave', ['casual', 'sick', 'earned', 'unpaid'].every((k) => !!types.find((t) => t.key === k)))
      const casualBefore = (await leaveBalances(tx, e2, 2031))[0].types.find((t) => t.key === 'casual')!.pending
      const sick = await applyLeave(tx, e2, { fromDay: add(mon, 42), toDay: add(mon, 43), leaveTypeId: T('sick').id, reason: 'fever' })
      const bal2 = (await leaveBalances(tx, e2, 2031))[0]
      const tb = (k: string) => bal2.types.find((t) => t.key === k)!
      check('each kind has its own balance: Sick 6 a year, 2 waiting; Casual untouched', tb('sick').allowance === 6 && tb('sick').pending === sick.days && tb('casual').pending === casualBefore, JSON.stringify(bal2.types.map((t) => [t.key, t.allowance, t.pending])))
      await throws(tx, 'more Sick Leave than the year has is refused', () => applyLeave(tx, e2, { fromDay: add(mon, 49), toDay: add(mon, 55), leaveTypeId: T('sick').id, reason: 'long illness' }), /Sick Leave/)
      check('Unpaid Leave has no limit', tb('unpaid').allowance === null && tb('unpaid').left === null)
      // earned leave carries forward: last year's unused (15 - 5 taken = 10) comes along, within the max (30)
      await tx.execute(sql`reset role`)
      await tx.insert(hrLeaves).values({ userId: uE2.id, branchId: a.id, fromDay: '2030-05-06', toDay: '2030-05-10', kind: 'paid', leaveTypeId: T('earned').id, days: 5, reason: 'HR Test old leave', status: 'approved', appliedBy: uE2.id })
      await as(tx, e2)
      const earned = (await leaveBalances(tx, e2, 2031))[0].types.find((t) => t.key === 'earned')!
      check('Earned Leave: 15 a year + 10 carried from last year', earned.carried === 10 && earned.allowance === 25, JSON.stringify(earned))
      await throws(tx, 'an employee cannot add leave types', () => saveLeaveType(tx, e2, { name: 'Free Days', paid: true, daysAYear: 99 }), /Forbidden/)
      await as(tx, hr)
      const ownType = await saveLeaveType(tx, hr, { name: 'HR Test Study Leave', paid: true, daysAYear: 4 })
      check('HR adds a kind of leave for the branch', ownType.branchId === a.id && (await listLeaveTypes(tx, hr)).some((t) => t.id === ownType.id))
      await throws(tx, 'HR cannot change every branch’s types', () => saveLeaveType(tx, hr, { id: T('sick').id, name: 'Sick Leave', paid: true, daysAYear: 30 }), /head office/)
      await throws(tx, 'an unpaid kind is never carried forward', () => saveLeaveType(tx, hr, { name: 'HR Test Odd', paid: false, carryForward: true }), /carried forward/)
      await as(tx, mgrB)
      check('another branch does not see this branch’s own kind', !(await listLeaveTypes(tx, mgrB)).some((t) => t.id === ownType.id))
      // who is off
      await as(tx, hr)
      const offs = await whoIsOff(tx, hr, add(mon, 7).slice(0, 7))
      check('who is off: the approved leave shows on its working days only', offs.some((d) => d.people.some((p) => p.userId === uE1.id)) && offs.every((d) => weekday(d.day) !== 0 || !d.people.length))

      throw new Rollback()
    })
  } catch (e) { if (!(e instanceof Rollback)) { console.error(e); failed++ } }
  await pool.end()
  console.log(failed ? `\n${failed} FAILED` : '\nall checks passed (rolled back)')
  process.exitCode = failed ? 1 : 0
}
main()
