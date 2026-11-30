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
import { staffWorkTx } from '../modules/users/staff-work'
import { addTaskComment, addTaskDay, addTaskFile, askTaskHelp, createTask, getTaskChart, listTaskComments, listTaskDays, listTaskFiles, listTasks, receiversFor, saveTaskChart, setTaskStatus, taskReport, taskWorkOf } from '../modules/hr/tasks'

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


      // ---- round 3: daily, team, each-their-own, files, help, a manager for every branch ------------------------------
      await as(tx, head)
      const td = todayIST()
      // a daily task: overdue until today's update is written (unless today is the weekly off)
      const daily = await createTask(tx, head, { title: 'HR Test add two pages', kind: 'daily', assignedTo: alice.userId })
      await as(tx, alice)
      const sunday = new Date(`${td}T00:00:00Z`).getUTCDay() === 0
      let dRow = (await listTasks(tx, alice, 'mine')).find((t) => t.id === daily.id)!
      check('a daily task: no update yet today = overdue (not on the weekly off)', dRow.kind === 'daily' && !dRow.todayDone && dRow.overdue === !sunday && dRow.dueOn === null)
      await addTaskDay(tx, alice, daily.id, 'added two pages')
      dRow = (await listTasks(tx, alice, 'mine')).find((t) => t.id === daily.id)!
      check('…today written: not overdue, and it moves to in progress', dRow.todayDone && !dRow.overdue && dRow.status === 'in_progress')
      await addTaskDay(tx, alice, daily.id, 'added three pages')
      const ds = await listTaskDays(tx, daily.id)
      check('…written again today: replaced, one update a day', ds.length === 1 && ds[0].note === 'added three pages')
      await as(tx, bob)
      await throws(tx, '…someone else cannot write its update', () => addTaskDay(tx, bob, daily.id, 'me too'), /not found|Only the person/)

      // the report (Tasks -> Report): the tasks given in a period, and one person's daily work
      await as(tx, hr)
      check('report: "See every task" sees the branch’s tasks given today', (await taskReport(tx, hr, td, td)).some((t) => t.id === daily.id))
      check('report: an earlier period has none of today’s tasks', !(await taskReport(tx, hr, '2000-01-01', '2000-01-31')).some((t) => t.id === daily.id))
      const hrWork = await taskWorkOf(tx, alice.userId, td, td)
      check('report: the person’s daily work of the day, as they wrote it', hrWork.some((x) => x.taskId === daily.id && x.note === 'added three pages' && x.day === td))
      await as(tx, alice)
      check('report: without "See every task", the tasks given to me are in mine', (await taskReport(tx, alice, td, td)).some((t) => t.id === daily.id))
      await as(tx, carol)
      check('report: someone else without "See every task" does not see it', !(await taskReport(tx, carol, td, td)).some((t) => t.id === daily.id))
      check('report: …nor its daily work', !(await taskWorkOf(tx, alice.userId, td, td)).some((x) => x.taskId === daily.id))

      // the staff page (Users & Staff -> a name): attendance, leaves, tasks and weekly reports together, each with its tick
      await as(tx, hr)
      const sw = await staffWorkTx(tx, hr, alice.userId, { from: week < td ? week : td, to: td })
      check('staff page: the tasks given to the person', !!sw.tasks && sw.tasks.list.some((t) => t.id === daily.id), JSON.stringify(sw.tasks?.list.length))
      check('staff page: their weekly report with the manager’s summary', !!sw.weekly && sw.weekly.some((r) => r.week === week && !!r.done), JSON.stringify(sw.weekly?.map((r) => [r.week, !!r.done, r.reviewStatus])))
      check('staff page: attendance for HR (with "See")', !sw.employee || !!sw.attendance, JSON.stringify({ emp: !!sw.employee, att: !!sw.attendance }))
      await as(tx, carol)
      const sw2 = await staffWorkTx(tx, carol, alice.userId, { from: td, to: td })
      check('staff page: without the ticks, no tasks, attendance, leaves or weekly reports', !sw2.tasks && !sw2.attendance && !sw2.weekly && !sw2.leaves)

      // each their own: one task per person, in a group
      await as(tx, head)
      const each = await createTask(tx, head, { title: 'HR Test read the policy', assignees: [alice.userId, bob.userId], mode: 'each', link: 'https://example.com/policy' })
      await tx.execute(sql`reset role`)
      const eachRows = (await tx.execute<{ assigned_to: string; group_id: string | null; team: boolean; link: string | null }>(sql`select assigned_to, group_id, team, link from tasks where id in ${sql.raw(`('${each.ids.join("','")}')`)}`)).rows
      check('each their own: one task each, sharing a group, with the link', each.ids.length === 2 && new Set(eachRows.map((r) => r.assigned_to)).size === 2 && eachRows.every((r) => r.group_id && r.group_id === eachRows[0].group_id && !r.team && r.link === 'https://example.com/policy'))
      await as(tx, head)
      await throws(tx, 'a link must be a web address', () => createTask(tx, head, { title: 'HR Test bad link', assignedTo: alice.userId, link: 'javascript:alert(1)' }), /http/)

      // a team: one task, the others see it and work it
      const teamT = await createTask(tx, head, { title: 'HR Test set up the lab', assignees: [alice.userId, bob.userId], mode: 'team' })
      await as(tx, bob)
      const tb = (await listTasks(tx, bob, 'mine')).find((t) => t.id === teamT.ids[0])
      check('a team task: one task; a team member sees it with the team', teamT.ids.length === 1 && !!tb && tb.team && tb.assignedTo === alice.userId && tb.members.some((m) => m.id === bob.userId))
      await setTaskStatus(tx, bob, teamT.ids[0], 'in_progress')
      check('…and a team member works it', (await listTasks(tx, bob, 'mine')).find((t) => t.id === teamT.ids[0])?.status === 'in_progress')
      await as(tx, carol)
      check('…someone outside the team does not see it', !(await listTasks(tx, carol, 'mine')).some((t) => t.id === teamT.ids[0]))

      // files: a PDF, not anything else
      await as(tx, bob)
      await addTaskFile(tx, bob, { taskId: teamT.ids[0], fileName: 'plan.pdf', bytes: Buffer.from('%PDF-1.4\n% test\n') })
      check('a team member attaches a PDF to the task', (await listTaskFiles(tx, teamT.ids[0])).some((f) => f.fileName === 'plan.pdf' && f.mime === 'application/pdf'))
      await throws(tx, '…but not any other kind of file', () => addTaskFile(tx, bob, { taskId: teamT.ids[0], fileName: 'x.exe', bytes: Buffer.from('MZ\x90\x00') }), /PDF, a picture/)
      // a voice note (0159): recorded in the browser - WebM from Chrome / Android, MP4 (M4A) from iPhone - with its length
      const webm = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.from('voice')])
      await addTaskFile(tx, bob, { taskId: teamT.ids[0], fileName: 'voice-note.webm', bytes: webm, voiceSecs: 23.4 })
      const m4a = Buffer.concat([Buffer.from([0, 0, 0, 0x20]), Buffer.from('ftypM4A voice')])
      await addTaskFile(tx, bob, { taskId: teamT.ids[0], fileName: 'voice-note.m4a', bytes: m4a, voiceSecs: 5 })
      const vf = (await listTaskFiles(tx, teamT.ids[0])).filter((f) => f.mime.startsWith('audio/'))
      check('voice notes on a task: saved as audio, with their length', vf.length === 2 && vf.some((f) => f.mime === 'audio/webm' && f.voiceSecs === 23) && vf.some((f) => f.mime === 'audio/mp4' && f.voiceSecs === 5), JSON.stringify(vf.map((f) => [f.mime, f.voiceSecs])))
      check('…a PDF has no voice length', (await listTaskFiles(tx, teamT.ids[0])).find((f) => f.mime === 'application/pdf')?.voiceSecs == null)
      await as(tx, carol)
      await throws(tx, '…and someone who does not see the task cannot', () => addTaskFile(tx, carol, { taskId: teamT.ids[0], fileName: 'y.pdf', bytes: Buffer.from('%PDF-1.4\n') }), /not found|row-level|policy/i)

      // need help: asked by the person, seen by the giver, marked helped by the giver
      await as(tx, alice)
      await askTaskHelp(tx, alice, daily.id, 'which chapter first?')
      await as(tx, head)
      const hRow = (await listTasks(tx, head, 'given')).find((t) => t.id === daily.id)
      check('Need help: the giver sees it asked, with the note', !!hRow?.helpAt && hRow.helpNote === 'which chapter first?')
      await as(tx, bob)
      await throws(tx, '…only the giver marks it helped', () => askTaskHelp(tx, bob, daily.id, null), /not found|Only the person who gave/)
      await as(tx, head)
      await askTaskHelp(tx, head, daily.id, null)
      check('…marked helped', !(await listTasks(tx, head, 'given')).find((t) => t.id === daily.id)?.helpAt)

      // a manager gives tasks to the staff of every branch
      await tx.execute(sql`reset role`)
      await tx.execute(sql`update hr_employees set is_manager = true where user_id = ${bob.userId}`)
      await as(tx, bob)
      const bobTo = await receiversFor(tx, bob)
      check('a manager gives tasks to the staff of every branch', bobTo.some((p) => p.id === bee.userId) && bobTo.some((p) => p.id === alice.userId) && !bobTo.some((p) => p.id === bob.userId))
      const cross = await createTask(tx, bob, { title: 'HR Test from the other branch', assignedTo: bee.userId })
      await as(tx, bee)
      check('…and the other branch’s person gets it', (await listTasks(tx, bee, 'mine')).some((t) => t.id === cross.id))
      await as(tx, alice)
      check('someone not a manager still only gives by the chart', !(await receiversFor(tx, alice)).some((p) => p.id === bee.userId))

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
