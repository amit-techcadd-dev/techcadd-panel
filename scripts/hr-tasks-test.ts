// Tasks, the task chart and weekly reports against the local dev DB, in ONE rolled-back transaction: who may give tasks to
// whom, who sees what, comments, own weekly reports, the team view's missing list and reviewing. Own fixtures only.
// Run: npx dotenv -e .env.local -- tsx --conditions react-server scripts/hr-tasks-test.ts
import { sql } from 'drizzle-orm'
import { db, pool } from '../lib/db/client'
import { branches, hrEmployees, userRoles, users, weeklyReports } from '../lib/db/schema'
import { applyTenant, type Actor, type Tx } from '../lib/db/withTenant'
import { todayIST } from '../lib/ist'
import { weekStartOf } from '../modules/hr/days'
import { myReports, reviewReport, saveMyReport, teamWeek } from '../modules/hr/reports'
import { addTaskComment, createTask, getTaskChart, listTaskComments, listTasks, receiversFor, saveTaskChart, setTaskStatus } from '../modules/hr/tasks'

if (!/127\.0\.0\.1:5544|localhost:5544/.test(process.env.DATABASE_URL ?? '')) throw new Error('Refusing to run: DATABASE_URL is not the local dev database (127.0.0.1:5544)')
process.env.MESSAGES = 'off'

class Rollback extends Error {}
let failed = 0
const check = (n: string, ok: boolean, x = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x ? ' - ' + x : ''}`); if (!ok) failed++ }
async function throws(tx: Tx, name: string, fn: () => Promise<unknown>, match?: RegExp) {
  await tx.execute(sql`savepoint sp`)
  try { await fn(); check(name, false, 'expected an error') }
  catch (e) {
    await tx.execute(sql`rollback to savepoint sp`)
    const msg = String(e) + ' ' + String((e as { cause?: unknown }).cause ?? '')
    check(name, !match || match.test(msg), match ? msg.slice(0, 140).replace(/\s+/g, ' ') : '')
  }
}
const as = async (tx: Tx, a: Actor) => { await tx.execute(sql`reset role`); await applyTenant(tx, a) }

async function main() {
  try {
    await db.transaction(async (tx) => {
      const [A] = await tx.insert(branches).values({ code: 'HTA', name: 'HR Test Branch A', status: 'active' }).returning()
      const [B] = await tx.insert(branches).values({ code: 'HTB', name: 'HR Test Branch B', status: 'active' }).returning()
      const mk = async (branchId: string | null, name: string, role: string): Promise<Actor> => {
        const [u] = await tx.insert(users).values({ branchId, name: `HR Test ${name}`, email: `hrtest-${name.toLowerCase()}@test.invalid`, passwordHash: 'x' }).returning()
        await tx.insert(userRoles).values({ userId: u.id, role })
        return { userId: u.id, role, roles: [role], branchId }
      }
      const hr = await mk(A.id, 'HR', 'hr')
      const alice = await mk(A.id, 'Alice', 'employee')
      const bob = await mk(A.id, 'Bob', 'employee')
      const carol = await mk(A.id, 'Carol', 'employee')
      const mgr = await mk(A.id, 'Manager', 'branch_manager')
      const mgrB = await mk(B.id, 'ManagerB', 'branch_manager')
      const bee = await mk(B.id, 'Bee', 'employee')
      const head = await mk(null, 'Head', 'super_admin')
      for (const [p, code] of [[alice, 'HTA1'], [bob, 'HTA2'], [hr, 'HTA3']] as const) await tx.insert(hrEmployees).values({ userId: p.userId, branchId: A.id, empCode: code }).onConflictDoUpdate({ target: hrEmployees.userId, set: { empCode: code } })
      await tx.insert(hrEmployees).values({ userId: bee.userId, branchId: B.id, empCode: 'HTB1' }).onConflictDoUpdate({ target: hrEmployees.userId, set: { empCode: 'HTB1' } })
      // carol stays a login without an HR profile (e.g. made before HR, profile removed): the database made one; take it away
      await tx.execute(sql`delete from hr_employees where user_id = ${carol.userId}`)

      // ---- the task chart --------------------------------------------------------------------------------------------
      await as(tx, hr)
      const chart = await getTaskChart(tx, hr)
      check('the chart lists the branch staff only', chart.people.some((p) => p.id === alice.userId) && !chart.people.some((p) => p.id === bee.userId || p.id === head.userId))
      await saveTaskChart(tx, hr, { add: [[alice.userId, bob.userId]], remove: [] })
      await throws(tx, 'nobody is ticked to give tasks to themselves', () => saveTaskChart(tx, hr, { add: [[alice.userId, alice.userId]], remove: [] }), /themselves/)
      await throws(tx, 'the chart only joins staff of the branch', () => saveTaskChart(tx, hr, { add: [[alice.userId, bee.userId]], remove: [] }), /staff of this branch/)
      await as(tx, alice)
      await throws(tx, 'an employee cannot change the chart', () => saveTaskChart(tx, alice, { add: [[bob.userId, alice.userId]], remove: [] }), /Forbidden/)

      // ---- giving tasks --------------------------------------------------------------------------------------------
      const rA = await receiversFor(tx, alice)
      check('A may give to B (ticked), and only to B', rA.length === 1 && rA[0].id === bob.userId, JSON.stringify(rA.map((p) => p.name)))
      check('"Give to" shows the person’s branch', !!rA[0]?.branch, String(rA[0]?.branch))
      const t1 = await createTask(tx, alice, { assignedTo: bob.userId, title: 'HR Test task A to B', priority: 'high', dueOn: '2000-01-01' })
      await throws(tx, 'A cannot give to C (not ticked)', () => createTask(tx, alice, { assignedTo: carol.userId, title: 'nope' }), /may not give/)
      await throws(tx, 'nobody gives a task to themselves', () => createTask(tx, alice, { assignedTo: alice.userId, title: 'me' }), /yourself/)
      await as(tx, bob)
      await throws(tx, 'B cannot give back to A until ticked', () => createTask(tx, bob, { assignedTo: alice.userId, title: 'back' }), /may not give/)
      await as(tx, hr)
      await saveTaskChart(tx, hr, { add: [[bob.userId, alice.userId], [mgr.userId, hr.userId], [hr.userId, mgr.userId]], remove: [] })
      await as(tx, bob)
      const t2 = await createTask(tx, bob, { assignedTo: alice.userId, title: 'HR Test task B to A' })
      check('once ticked, B gives to A', !!t2.id)
      await as(tx, mgr)
      const rM = await receiversFor(tx, mgr)
      check('"Give tasks to anyone" reaches everyone of the branch but themselves', [alice, bob, carol, hr].every((p) => rM.some((x) => x.id === p.userId)) && !rM.some((x) => x.id === mgr.userId || x.id === bee.userId))
      check('…each with their branch', rM.every((x) => !!x.branch))
      const t3 = await createTask(tx, mgr, { assignedTo: carol.userId, title: 'HR Test task M to C' })
      await throws(tx, 'a branch manager cannot give to another branch', () => createTask(tx, mgr, { assignedTo: bee.userId, title: 'far' }), /may not give/)

      // ---- who sees what ---------------------------------------------------------------------------------------------
      await as(tx, carol)
      const cMine = await listTasks(tx, carol, 'mine')
      check('the receiver sees the task given to them', cMine.length === 1 && cMine[0].id === t3.id)
      await throws(tx, 'someone else cannot move another person’s task', () => setTaskStatus(tx, carol, t1.id, 'done'), /not found/)
      await throws(tx, 'someone else cannot comment on it', () => addTaskComment(tx, carol, t1.id, 'hi'), /not found/)
      await throws(tx, '"All of the branch" needs "See every task"', () => listTasks(tx, carol, 'all'), /Forbidden/)
      await as(tx, hr)
      const all = await listTasks(tx, hr, 'all')
      check('"See every task" shows the branch’s tasks', [t1.id, t2.id, t3.id].every((id) => all.some((t) => t.id === id)))
      check('an overdue task is flagged', all.find((t) => t.id === t1.id)?.overdue === true)
      await as(tx, mgrB)
      const allB = await listTasks(tx, mgrB, 'all')
      check('another branch sees none of them', !allB.some((t) => [t1.id, t2.id, t3.id].includes(t.id)))

      // ---- working a task --------------------------------------------------------------------------------------------
      await as(tx, bob)
      await setTaskStatus(tx, bob, t1.id, 'in_progress')
      await addTaskComment(tx, bob, t1.id, 'Started on it')
      await throws(tx, 'the receiver cannot cancel', () => setTaskStatus(tx, bob, t1.id, 'cancelled'), /cancel/)
      await setTaskStatus(tx, bob, t1.id, 'done')
      check('the receiver marks it done', (await listTasks(tx, bob, 'mine', { status: 'closed' })).some((t) => t.id === t1.id && t.status === 'done'))
      await as(tx, alice)
      await addTaskComment(tx, alice, t1.id, 'Thanks')
      const comments = await listTaskComments(tx, t1.id)
      check('giver and receiver share the comments', comments.length === 2 && comments[0].body === 'Started on it')
      await setTaskStatus(tx, alice, t1.id, 'open')
      await setTaskStatus(tx, alice, t1.id, 'cancelled')
      check('the giver reopens and cancels', (await listTasks(tx, alice, 'given', { status: 'all' })).find((t) => t.id === t1.id)?.status === 'cancelled')

      // ---- weekly reports --------------------------------------------------------------------------------------------
      const week = weekStartOf(todayIST())
      await as(tx, alice)
      await saveMyReport(tx, alice, { week, done: 'HR Test: did the work', nextPlan: 'more' })
      const mine = await myReports(tx, alice)
      check('the person writes this week’s report and sees it', mine.week === week && mine.current?.done === 'HR Test: did the work')
      await saveMyReport(tx, alice, { week, done: 'HR Test: did more work' })
      check('and can change it before review', (await myReports(tx, alice)).current?.done === 'HR Test: did more work')
      await throws(tx, 'no report for a week long gone', () => saveMyReport(tx, alice, { week: '2000-01-03', done: 'old stuff' }), /this week or last week/)
      await throws(tx, 'nobody writes someone else’s report (RLS)', () => tx.insert(weeklyReports).values({ userId: bob.userId, branchId: A.id, weekStart: week, done: 'forged' }), /row-level security|policy/)
      await as(tx, carol)
      await throws(tx, 'someone without an HR profile writes none', () => saveMyReport(tx, carol, { week, done: 'no profile' }), /HR profile/)
      await as(tx, hr)
      await saveMyReport(tx, hr, { week, done: 'HR Test: HR own week' })
      const team = await teamWeek(tx, hr, week)
      check('the team view lists the written reports', team.reports.some((r) => r.userId === alice.userId) && team.reports.some((r) => r.userId === hr.userId))
      check('and who has not written theirs', team.missing.some((m) => m.userId === bob.userId) && !team.missing.some((m) => m.userId === alice.userId || m.userId === bee.userId))
      const own = team.reports.find((r) => r.userId === hr.userId)!
      await throws(tx, 'nobody reviews their own report', () => reviewReport(tx, hr, own.id, 'me'), /own report/)
      const ar = team.reports.find((r) => r.userId === alice.userId)!
      await reviewReport(tx, hr, ar.id, 'Good week')
      await as(tx, bob)
      await throws(tx, 'reviewing needs the "Review" tick', () => reviewReport(tx, bob, ar.id, 'x'), /Forbidden/)
      await throws(tx, 'the team view needs "See everyone’s"', () => teamWeek(tx, bob, week), /Forbidden/)
      await as(tx, alice)
      const after = await myReports(tx, alice)
      check('the person sees the review note', after.current?.reviewNote === 'Good week' && !!after.current?.reviewedByName)
      await throws(tx, 'a reviewed report is closed', () => saveMyReport(tx, alice, { week, done: 'changed later' }), /reviewed/)
      await as(tx, mgrB)
      const teamB = await teamWeek(tx, mgrB, week)
      check('another branch sees none of these reports', !teamB.reports.some((r) => r.userId === alice.userId) && teamB.missing.some((m) => m.userId === bee.userId))

      throw new Rollback()
    })
  } catch (e) {
    if (!(e instanceof Rollback)) { console.error(e); failed++ }
  }
  await pool.end()
  console.log(failed ? `\n${failed} FAILED` : '\nall checks passed (rolled back)')
  process.exitCode = failed ? 1 : 0
}
main()
