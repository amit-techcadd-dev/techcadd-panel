// The weekly summary against the local dev DB, in ONE rolled-back transaction: the employee's report with a
// self-rating, the week's facts (attendance and tasks), the manager's draft (hidden from the employee), sharing (the
// report closes), the employee acknowledging (and nothing else), and who may see / write what.
// Run: npx dotenv -e .env.local -- tsx --conditions react-server scripts/hr-weekly-test.ts
import { eq, sql } from 'drizzle-orm'
import { db, pool } from '../lib/db/client'
import { branches, hrAttendance, hrEmployees, tasks, users, weeklyReviews } from '../lib/db/schema'
import { applyTenant, type Actor, type Tx } from '../lib/db/withTenant'
import { todayIST } from '../lib/ist'
import { weekStartOf } from '../modules/hr/days'
import { saveMyReport } from '../modules/hr/reports'
import { ackReview, myReviews, personWeek, saveReview, teamSummary } from '../modules/hr/weekly'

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
  const lastWeek = add(weekStartOf(todayIST()), -7) // Monday of last week: every day of it is over
  const day = (n: number) => add(lastWeek, n) // 0 = Monday … 6 = Sunday (the weekly off)
  try {
    await db.transaction(async (tx) => {
      const [a] = await tx.insert(branches).values({ code: 'HRWA', name: 'HR Test Weekly A' }).returning()
      const [b] = await tx.insert(branches).values({ code: 'HRWB', name: 'HR Test Weekly B' }).returning()
      const mk = async (branchId: string | null, name: string) => (await tx.insert(users).values({ branchId, name: `HR Test ${name}`, email: `hr-week-test-${name.toLowerCase()}@test.invalid`, passwordHash: 'x' }).returning())[0]
      const uHr = await mk(a.id, 'Mgr'), uE1 = await mk(a.id, 'Emp1'), uE2 = await mk(a.id, 'Emp2'), uB = await mk(b.id, 'MgrB')
      const mgr: Actor = { userId: uHr.id, role: 'hr', branchId: a.id }
      const e1: Actor = { userId: uE1.id, role: 'employee', branchId: a.id }
      const e2: Actor = { userId: uE2.id, role: 'employee', branchId: a.id }
      const mgrB: Actor = { userId: uB.id, role: 'branch_manager', branchId: b.id }
      await tx.insert(hrEmployees).values([
        { userId: uHr.id, branchId: a.id, empCode: 'HRTW-M', joiningDate: '2025-01-01' },
        { userId: uE1.id, branchId: a.id, empCode: 'HRTW-E1', joiningDate: '2025-01-01', designation: 'Counselor' },
        { userId: uE2.id, branchId: a.id, empCode: 'HRTW-E2', joiningDate: '2025-01-01' },
        { userId: uB.id, branchId: b.id, empCode: 'HRTW-B', joiningDate: '2025-01-01' },
      ])
      // Emp1 last week: Mon full, Tue 30 min late, Wed absent, Thu-Sat full; Sunday off
      const rec = (n: number, i: string) => ({ userId: uE1.id, branchId: a.id, day: day(n), checkIn: i, checkOut: '18:00:00', inSource: 'manual', outSource: 'manual' })
      await tx.insert(hrAttendance).values([rec(0, '09:00:00'), rec(1, '09:30:00'), rec(3, '09:00:00'), rec(4, '09:00:00'), rec(5, '09:00:00')])
      await tx.insert(tasks).values([
        { branchId: a.id, title: 'HR Test: call 20 leads', assignedBy: uHr.id, assignedTo: uE1.id, status: 'done', doneAt: new Date(`${day(2)}T06:00:00Z`) },
        { branchId: a.id, title: 'HR Test: old follow-ups', assignedBy: uHr.id, assignedTo: uE1.id, status: 'open', dueOn: add(lastWeek, -3) },
      ])

      // ---- step 1: the employee ---------------------------------------------------------------------------------
      await as(tx, e1)
      await throws(tx, 'a self-rating is 1 to 5', () => saveMyReport(tx, e1, { week: lastWeek, done: 'HR Test: worked', selfRating: 7 }), /1 to 5/)
      await saveMyReport(tx, e1, { week: lastWeek, done: 'HR Test: 3 admissions', nextPlan: 'more calls', blockers: 'phone line down', highlight: 'Closed a group of 4', selfRating: 4 })

      // ---- the team view and step 2: the facts ------------------------------------------------------------------
      await as(tx, mgr)
      let team = await teamSummary(tx, mgr, lastWeek)
      const row = (t: typeof team, u: string) => t.rows.find((r) => r.userId === u)
      check('team view: Emp1 has written (self-rating 4), Emp2 is missing', row(team, uE1.id)?.status === 'written' && row(team, uE1.id)?.report?.selfRating === 4 && row(team, uE2.id)?.status === 'missing')
      check('team view counts a blocker', team.stats.blockers === 1 && team.stats.written === 1)
      let pw = await personWeek(tx, mgr, uE1.id, lastWeek)
      const at = pw.facts.attendance
      check('facts: 6 working days, 5 present, 1 late, 1 absent', !!at && at.workDays === 6 && at.present === 5 && at.late === 1 && at.absent === 1, JSON.stringify(at))
      check('facts: 1 task done that week (with its title), 1 overdue', pw.facts.tasks?.done === 1 && pw.facts.tasks.overdue === 1 && pw.facts.tasks.doneTitles.includes('HR Test: call 20 leads'), JSON.stringify(pw.facts.tasks))
      check('the report is there with the highlight', pw.report?.highlight === 'Closed a group of 4' && pw.canWrite)

      // ---- step 3: the manager ----------------------------------------------------------------------------------
      await throws(tx, 'sharing needs a rating and something said', () => saveReview(tx, mgr, { userId: uE1.id, week: lastWeek, wentWell: 'good', share: true }), /rating/)
      await saveReview(tx, mgr, { userId: uE1.id, week: lastWeek, rating: 4, wentWell: 'HR Test: strong closing', toImprove: 'log calls same day', goalsNext: '5 admissions' })
      await as(tx, e1)
      check('a draft is hidden from the employee', (await personWeek(tx, e1, uE1.id, lastWeek)).review === null && (await myReviews(tx, e1)).length === 0)
      await saveMyReport(tx, e1, { week: lastWeek, done: 'HR Test: 3 admissions (fixed)', selfRating: 4 })
      check('…and their report stays open while it is a draft', (await personWeek(tx, e1, uE1.id, lastWeek)).report?.done === 'HR Test: 3 admissions (fixed)')
      await as(tx, mgr)
      await throws(tx, 'nobody writes the summary of their own week', () => saveReview(tx, mgr, { userId: uHr.id, week: lastWeek, rating: 3, wentWell: 'me' }), /own week/)
      await saveReview(tx, mgr, { userId: uE1.id, week: lastWeek, rating: 4, wentWell: 'HR Test: strong closing', toImprove: 'log calls same day', goalsNext: '5 admissions', share: true })
      await as(tx, e1)
      pw = await personWeek(tx, e1, uE1.id, lastWeek)
      check('shared: the employee sees the manager’s part', pw.review?.rating === 4 && pw.review.goalsNext === '5 admissions' && pw.status === 'shared' && !pw.canWrite)
      await throws(tx, 'shared: their report is closed', () => saveMyReport(tx, e1, { week: lastWeek, done: 'changed after' }), /reviewed/)
      await throws(tx, 'the employee cannot change the manager’s rating (trigger)', () => tx.update(weeklyReviews).set({ rating: 5 }).where(eq(weeklyReviews.userId, uE1.id)), /only acknowledge/)

      // ---- step 4: acknowledging --------------------------------------------------------------------------------
      await ackReview(tx, e1, { week: lastWeek, reply: 'Thanks, will log calls daily' })
      await throws(tx, 'acknowledged once only', () => ackReview(tx, e1, { week: lastWeek }), /Already/)
      check('My HR lists it acknowledged with the reply', (await myReviews(tx, e1))[0]?.employeeReply === 'Thanks, will log calls daily' && !!(await myReviews(tx, e1))[0]?.ackAt)
      await as(tx, mgr)
      await throws(tx, 'an acknowledged summary is closed', () => saveReview(tx, mgr, { userId: uE1.id, week: lastWeek, rating: 2, wentWell: 'x', share: true }), /acknowledged/)

      // ---- someone who did not write ----------------------------------------------------------------------------
      await saveReview(tx, mgr, { userId: uE2.id, week: lastWeek, rating: 2, toImprove: 'HR Test: write your weekly report', share: true })
      await as(tx, e2)
      await throws(tx, 'once the manager has shared the week, a late report is refused', () => saveMyReport(tx, e2, { week: lastWeek, done: 'late' }), /closed/)
      await throws(tx, 'an employee cannot open someone else’s week', () => personWeek(tx, e2, uE1.id, lastWeek), /Forbidden/)
      await throws(tx, 'an employee cannot write a summary', () => saveReview(tx, e2, { userId: uE1.id, week: lastWeek, rating: 3, wentWell: 'x' }), /Forbidden/)
      await throws(tx, 'nor ack a summary nobody shared with them for another week', () => ackReview(tx, e2, { week: add(lastWeek, -7) }), /no summary/)

      await as(tx, mgr)
      team = await teamSummary(tx, mgr, lastWeek)
      check('team view: Emp1 acknowledged, Emp2 shared; averages', row(team, uE1.id)?.status === 'acknowledged' && row(team, uE2.id)?.status === 'shared' && team.stats.avgRating === 3 && team.stats.avgSelf === 4, JSON.stringify(team.stats))
      const next = await personWeek(tx, mgr, uE1.id, weekStartOf(todayIST()))
      check('the next week shows last week in the history', next.history[0]?.week === lastWeek && next.history[0].rating === 4 && next.history[0].selfRating === 4)

      await as(tx, mgrB)
      check('another branch sees none of them', !(await teamSummary(tx, mgrB, lastWeek)).rows.some((r) => r.userId === uE1.id))
      await throws(tx, '…and cannot open one', () => personWeek(tx, mgrB, uE1.id, lastWeek), /not found/i)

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
