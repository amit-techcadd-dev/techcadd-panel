// Class Management: one trainer on two batches at the same time, the syllabus ticked per student (a student on
// another course than the batch's), and attendance counted from each student's joining date — against the real DB
// in ONE rolled-back transaction, each step as the person doing it (row-level security on).
import { sql } from 'drizzle-orm'
import { db, pool } from '../lib/db/client'
import { branches, courses, departments, users } from '../lib/db/schema'
import { applyTenant, type Actor, type Tx } from '../lib/db/withTenant'
import { addBatchMember, batchRoster, createBatch, createSession, markAttendance, setBatchTrainer } from '../modules/academics/service'
import { todayIST } from '../lib/ist'
import { createRegistration } from '../modules/registrations/service'
import { batchStudentSyllabus, markMyTopic, setDayTopics, setStudentTopics, setStudentsTopics, setTopicsCovered } from '../modules/teaching/service'
import { attendanceGrid, saveAttendanceGrid } from '../modules/teaching/bulk-attendance'
import { myStudy } from '../modules/portal/study'
import { fitsBatch } from '../lib/class-time'
import { onlineCovered } from '../modules/academics/online-cover'
import { teachingDash } from '../modules/home/teaching-dash'
import { askClassTime, askCourseComplete, closeCompleteAsk, decideTimeAsk } from '../modules/academics/trainer-asks'

class Rollback extends Error {}
let failed = 0
const check = (n: string, ok: boolean, x = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x ? ' - ' + x : ''}`); if (!ok) failed++ }
async function throws(tx: Tx, name: string, fn: () => Promise<unknown>, match: RegExp) {
  await tx.execute(sql`savepoint sp`)
  try { await fn(); check(name, false, 'expected error') }
  catch (e) { await tx.execute(sql`rollback to savepoint sp`); check(name, match.test(String(e)), String(e).slice(0, 110)) }
}
const as = async (tx: Tx, a: Actor) => { await tx.execute(sql`reset role`); await applyTenant(tx, a) }

async function main() {
  // class time against batch hours: one must lie inside the other
  check('time: a 3-hour class (10–1) fits a 10–12 batch', fitsBatch({ start: '10:00', minutes: 180 }, { start: '10:00', end: '12:00' }).ok)
  check('time: … and a 12–1 batch (the same student in two batches)', fitsBatch({ start: '10:00', minutes: 180 }, { start: '12:00', end: '13:00' }).ok)
  check('time: a 1-hour class (10–11) fits a 10–12 batch', fitsBatch({ start: '10:00', minutes: 60 }, { start: '10:00', end: '12:00' }).ok)
  check('time: 11–1 against a 10–12 batch is a wrong match', !fitsBatch({ start: '11:00', minutes: 120 }, { start: '10:00', end: '12:00' }).ok)
  check('time: no overlap is a wrong match', !fitsBatch({ start: '15:00', minutes: 60 }, { start: '10:00', end: '12:00' }).ok)
  check('time: unknown times always fit', fitsBatch({ start: null, minutes: null }, { start: '10:00', end: '12:00' }).ok)
  try {
    await db.transaction(async (tx) => {
      const [b] = await tx.insert(branches).values({ code: 'CMT', name: 'Class mgmt test', status: 'active' }).returning()
      const mk = async (name: string) => (await tx.insert(users).values({ branchId: b.id, name, email: `${name}@cm.test.invalid`, passwordHash: 'x' }).returning())[0]
      const [ua, ut, us1] = [await mk('am'), await mk('tr'), await mk('st1')]
      await tx.execute(sql`insert into user_roles (user_id, role) values (${ut.id}, 'trainer')`)
      const [dept] = await tx.select().from(departments).limit(1)
      const [cA] = await tx.insert(courses).values({ departmentId: dept.id, title: 'CM ABC tech', fee: 1000 } as never).returning()
      const [cB] = await tx.insert(courses).values({ departmentId: dept.id, title: 'CM CDA tech', fee: 1000 } as never).returning()
      const topic = async (c: string, t: string, n: number) => (await tx.execute<{ id: string }>(sql`insert into course_topics (course_id, title, sort_order) values (${c}, ${t}, ${n}) returning id`)).rows[0].id
      const a1 = await topic(cA.id, 'A1', 1), a2 = await topic(cA.id, 'A2', 2), b1 = await topic(cB.id, 'B1', 1)
      const am: Actor = { userId: ua.id, role: 'academic_manager', branchId: b.id }
      const trainer: Actor = { userId: ut.id, role: 'trainer', branchId: b.id }
      const counselor: Actor = { userId: ua.id, role: 'counselor', branchId: b.id }

      // one trainer, two batches, same days and time
      await as(tx, am)
      const x = await createBatch(tx, am, { name: 'ABC 9-11', departmentId: dept.id, courseId: cA.id, trainerId: ut.id, days: [1, 2, 3, 4, 5], startTime: '09:00', endTime: '11:00', room: 'Lab 1' })
      const y = await createBatch(tx, am, { name: 'CDA 9-11', departmentId: dept.id, courseId: cB.id, days: [1, 2, 3, 4, 5], startTime: '09:00', endTime: '11:00', room: 'Lab 2' })
      await setBatchTrainer(tx, am, y.id, ut.id)
      check('a trainer can be given a second batch at the same time', true)
      await throws(tx, 'another trainer still cannot take a room in use', () => createBatch(tx, am, { name: 'Clash room', departmentId: dept.id, trainerId: ua.id, days: [1], startTime: '10:00', endTime: '12:00', room: 'lab 1' }), /Room lab 1 is already used/)

      // students: early on ABC, late on ABC (joins 2026-10-10), one on CDA sitting in the ABC batch
      await as(tx, counselor)
      const reg = (n: string, p: string, c: string, join: string) => createRegistration(tx, counselor, { person: { firstName: n, phone: p }, departmentId: dept.id, courseId: c, totalFee: 1000, enrollmentDate: '2026-09-01', joiningDate: join } as never)
      const r1 = await reg('Early', '9877700001', cA.id, '2026-09-01')
      const r2 = await reg('Late', '9877700002', cA.id, '2026-10-10')
      const r3 = await reg('Other', '9877700003', cB.id, '2026-09-01')
      await as(tx, am)
      for (const r of [r1, r2, r3]) await addBatchMember(tx, am, x.id, r.id)

      // attendance from the joining date
      await as(tx, trainer)
      const s = await createSession(tx, trainer, { batchId: x.id, sessionDate: '2026-10-05' })
      const ro = await batchRoster(tx, trainer, x.id, '2026-10-05')
      check('the roster shows who had not joined on that day', ro.rows.find((r) => r.registrationId === r2.id)?.notJoined === true && ro.rows.find((r) => r.registrationId === r1.id)?.notJoined === false)
      await markAttendance(tx, trainer, s.id, [r1, r2, r3].map((r) => ({ registrationId: r.id, present: false })))
      const n2 = (await tx.execute<{ n: number }>(sql`select count(*)::int n from attendance where registration_id = ${r2.id}`)).rows[0].n
      check('no mark is saved for a class before the student joined', n2 === 0)
      const s2 = await createSession(tx, trainer, { batchId: x.id, sessionDate: '2026-10-12' })
      await markAttendance(tx, trainer, s2.id, [r1, r2, r3].map((r) => ({ registrationId: r.id, present: true })))
      const pct = async (id: string) => (await tx.execute<{ pct: number; sessions_total: number }>(sql`select pct, sessions_total from v_attendance_pct where registration_id = ${id}`)).rows[0]
      check('late joiner: 1 class, 100%', (await pct(r2.id)).sessions_total === 1 && (await pct(r2.id)).pct === 100, JSON.stringify(await pct(r2.id)))
      check('early joiner: 2 classes, 50%', (await pct(r1.id)).sessions_total === 2 && (await pct(r1.id)).pct === 50, JSON.stringify(await pct(r1.id)))
      // the batch's roster: from the joining date to today, every class day counts (a day not marked = not present)
      const weekdays = (from: string) => { let n = 0; for (let d = new Date(`${from}T00:00:00Z`); d.toISOString().slice(0, 10) <= todayIST(); d.setUTCDate(d.getUTCDate() + 1)) if (d.getUTCDay() >= 1 && d.getUTCDay() <= 5) n++; return n }
      const roll = (await batchRoster(tx, trainer, x.id)).rows
      const early = roll.find((r) => r.registrationId === r1.id)!, late = roll.find((r) => r.registrationId === r2.id)!
      check('class days run from the joining date to today (Mon-Fri batch)', early.classDays === weekdays('2026-09-01') && late.classDays === weekdays('2026-10-10'), `${early.classDays}/${weekdays('2026-09-01')} ${late.classDays}/${weekdays('2026-10-10')}`)
      check('the % is present ÷ class days, so a few marked days do not show 100%', late.presentDays === 1 && late.pct === Math.round(100 / late.classDays) && late.pct < 100, JSON.stringify({ p: late.pct, d: late.classDays }))
      check('the days not marked yet are counted', early.markedDays === 2 && early.classDays - early.markedDays > 0)
      // a mark from before the joining date that is already there (old data) does not count
      await tx.execute(sql`reset role`)
      await tx.execute(sql`insert into attendance (session_id, registration_id, branch_id, present) values (${s.id}, ${r2.id}, ${b.id}, false)`)
      check('an old mark before the joining date is left out of the %', (await pct(r2.id)).pct === 100)

      // attendance and the syllabus are the trainer's only: the academic manager sees them, does not mark them
      await as(tx, am)
      await throws(tx, 'the academic manager cannot mark attendance (only the trainer)', () => markAttendance(tx, am, s2.id, [{ registrationId: r1.id, present: false }]), /Only the batch’s trainer/)
      await throws(tx, 'the academic manager cannot tick the syllabus', () => setStudentTopics(tx, am, x.id, r1.id, [a1], '2026-10-12'), /Only the batch’s trainer/)
      check('the academic manager still sees the roster, with the day each student joined the batch', (await batchRoster(tx, am, x.id)).rows.every((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.batchJoinedOn)))

      // syllabus per student
      await as(tx, trainer)
      await setStudentTopics(tx, trainer, x.id, r1.id, [a1], '2026-10-12')
      await setStudentTopics(tx, trainer, x.id, r3.id, [b1], '2026-10-12')
      await throws(tx, 'a topic of another course is refused for a student', () => setStudentTopics(tx, trainer, x.id, r3.id, [a2], '2026-10-12'), /not in this student/)
      const list = await batchStudentSyllabus(tx, trainer, x.id)
      const of = (id: string) => list.find((l) => l.registrationId === id)!
      check('each student sees their own course syllabus', of(r3.id).topics.map((t) => t.title).join() === 'B1' && of(r1.id).topics.length === 2)
      check('the tick is for that student only', of(r1.id).done === 1 && of(r2.id).done === 0 && of(r1.id).topics[0].by === 'student')
      // the day's class taught to some students: r2 only; r3 (other course) is skipped silently
      await setDayTopics(tx, trainer, x.id, '2026-10-12', [a2], null, [r2.id, r3.id])
      const l2 = await batchStudentSyllabus(tx, trainer, x.id)
      check('the day class ticks the topic only for the chosen students', l2.find((l) => l.registrationId === r2.id)!.topics.find((t) => t.id === a2)!.coveredOn === '2026-10-12' && !l2.find((l) => l.registrationId === r1.id)!.topics.find((t) => t.id === a2)!.coveredOn)

      // the student confirms: locked, and counted for completion
      await tx.execute(sql`reset role`)
      const pid = (await tx.execute<{ id: string }>(sql`update persons set user_id = ${us1.id} from registrations r where r.id = ${r1.id} and persons.id = r.person_id returning persons.id`)).rows[0].id
      const st: Actor = { userId: us1.id, role: 'student', branchId: b.id, personId: pid } as Actor
      await as(tx, st)
      await markMyTopic(tx, st, r1.id, a1, true)
      await throws(tx, 'the student cannot untick a topic both ticked', () => markMyTopic(tx, st, r1.id, a1, false), /Locked/)
      const study = (await myStudy(tx, st)).find((z) => z.registrationId === r1.id)!
      check('the portal shows the same whole-course attendance as the trainer', study.attendance.sessions === early.classDays && study.attendance.present === early.presentDays && study.attendance.pct === early.pct, JSON.stringify(study.attendance))
      check('the portal shows the trainer’s tick for the student', !!study.syllabus.find((t) => t.id === a1)?.coveredOn && !study.syllabus.find((t) => t.id === a2)?.coveredOn)
      await as(tx, trainer)
      await throws(tx, 'the trainer cannot untick it either', () => setStudentTopics(tx, trainer, x.id, r1.id, [a1], null), /Locked/)
      await tx.execute(sql`reset role`)
      const el = (await tx.execute<{ syllabus_covered: number; syllabus_total: number }>(sql`select syllabus_covered, syllabus_total from v_certificate_eligibility where registration_id = ${r1.id}`)).rows[0]
      check('certificate eligibility counts the per-student tick', el.syllabus_covered === 1 && el.syllabus_total === 2, JSON.stringify(el))
      // ---- bulk attendance: several days at once
      await as(tx, trainer)
      await setDayTopics(tx, trainer, x.id, '2026-10-12', [a1], 'kept topic')
      const g = await attendanceGrid(tx, trainer, x.id, '2026-10-09', '2026-10-13')
      check('bulk grid: 5 days, the 12th already held', g.days.length === 5 && g.days.find((d) => d.date === '2026-10-12')?.held === true && g.days.find((d) => d.date === '2026-10-13')?.held === false)
      check('bulk grid: the late joiner has no cell before joining, and the 12th shows what is marked', !(r2.id in g.marks['2026-10-09']) && g.marks['2026-10-12'][r1.id] === 'P')
      await throws(tx, 'bulk: a day ahead is refused', () => attendanceGrid(tx, trainer, x.id, '2026-10-09', '2099-01-01'), /today or an earlier day/)
      await throws(tx, 'bulk: changing an earlier day already marked needs "Change attendance"', () => saveAttendanceGrid(tx, trainer, x.id, [{ date: '2026-10-12', marks: [{ registrationId: r1.id, present: false }] }]), /Change attendance/)
      const saved = await saveAttendanceGrid(tx, trainer, x.id, [
        { date: '2026-10-09', marks: [{ registrationId: r1.id, present: true }, { registrationId: r3.id, present: false }] },
        { date: '2026-10-13', marks: [r1, r2, r3].map((r) => ({ registrationId: r.id, present: true })) },
      ])
      check('bulk: two days saved in one go', saved.days === 2 && saved.marks === 5, JSON.stringify(saved))
      const att = (await tx.execute<{ d: string; n: number; p: number }>(sql`select s.session_date::text d, count(*)::int n, count(*) filter (where a.present)::int p
        from attendance a join class_sessions s on s.id = a.session_id where s.batch_id = ${x.id} and s.session_date in ('2026-10-09', '2026-10-13') group by 1 order by 1`)).rows
      check('bulk: the marks are there, each day its own class', JSON.stringify(att) === JSON.stringify([{ d: '2026-10-09', n: 2, p: 1 }, { d: '2026-10-13', n: 3, p: 3 }]), JSON.stringify(att))
      const kept = (await tx.execute<{ topic: string | null }>(sql`select topic from class_sessions where batch_id = ${x.id} and session_date = '2026-10-12'`)).rows[0]
      check('bulk: a day’s topics are left as they were', !!kept.topic?.includes('A1'), kept.topic ?? '')

      // ---- bulk syllabus
      await tx.execute(sql`delete from batch_topics where batch_id = ${x.id}`)
      const t1 = await setTopicsCovered(tx, trainer, x.id, [a1, a2], '2026-10-12')
      check('bulk syllabus: two topics ticked for the batch at once', t1.changed === 2 && (await tx.execute(sql`select 1 from batch_topics where batch_id = ${x.id}`)).rows.length === 2)
      await throws(tx, 'bulk syllabus: a day ahead is refused', () => setTopicsCovered(tx, trainer, x.id, [a1], '2099-01-01'), /earlier day/)
      const t2 = await setTopicsCovered(tx, trainer, x.id, [a1, a2], null)
      check('bulk syllabus: and unticked at once', t2.changed + t2.locked === 2)
      const bst = await setStudentsTopics(tx, trainer, x.id, [r1.id, r2.id, r3.id], [a2], '2026-10-12')
      const marks = (await tx.execute<{ r: string }>(sql`select registration_id r from student_topic_marks where topic_id = ${a2}`)).rows.map((m) => m.r)
      check('bulk syllabus per student: the topic ticked for the ABC students; the CDA student is left out (not their syllabus)', bst.students === 3 && marks.includes(r1.id) && marks.includes(r2.id) && !marks.includes(r3.id), JSON.stringify({ bst, n: marks.length }))

      // modules go in order: module 2 waits until module 1 is complete (trainer AND student) for the student
      await tx.execute(sql`reset role`)
      const m1 = (await tx.execute<{ id: string }>(sql`insert into course_topics (course_id, title, module, sort_order) values (${cA.id}, 'M1 topic', 'Module 1', 10) returning id`)).rows[0].id
      const m2 = (await tx.execute<{ id: string }>(sql`insert into course_topics (course_id, title, module, sort_order) values (${cA.id}, 'M2 topic', 'Module 2', 20) returning id`)).rows[0].id
      await as(tx, trainer)
      await throws(tx, 'modules: module 2 cannot be marked before module 1', () => setStudentTopics(tx, trainer, x.id, r1.id, [m2], '2026-10-13'), /Module 2.*Module 1/)
      await setStudentTopics(tx, trainer, x.id, r1.id, [m1], '2026-10-13')
      await throws(tx, 'modules: nor while the student has not marked module 1 in the portal', () => setStudentTopics(tx, trainer, x.id, r1.id, [m2], '2026-10-13'), /not complete/)
      await tx.execute(sql`reset role`)
      await tx.execute(sql`insert into student_topics (registration_id, topic_id, branch_id) values (${r1.id}, ${m1}, ${b.id})`)
      await as(tx, trainer)
      check('modules: once both marked module 1, module 2 can be marked', (await setStudentTopics(tx, trainer, x.id, r1.id, [m2], '2026-10-13')) === 1)
      await throws(tx, 'modules: the whole batch waits for every student (one tick for all)', () => setTopicsCovered(tx, trainer, x.id, [m2], '2026-10-13'), /not complete for/)

      // trainer asks: a new class time (the counselor approves, the registration takes it) and course complete (checked first)
      await as(tx, trainer)
      await askClassTime(tx, trainer, { batchId: x.id, registrationId: r2.id, start: '16:00', minutes: 90, note: 'college' })
      await throws(tx, 'asks: one new time at a time per student', () => askClassTime(tx, trainer, { batchId: x.id, registrationId: r2.id, start: '17:00', minutes: 90 }), /already waiting/)
      await throws(tx, 'asks: course complete refused with what is missing', () => askCourseComplete(tx, trainer, x.id, r2.id), /not complete yet[\s\S]*Capstone/)
      await tx.execute(sql`reset role`)
      const [q] = (await tx.execute<{ id: string }>(sql`select id from class_time_requests where registration_id = ${r2.id}`)).rows
      const boss: Actor = { userId: ua.id, role: 'super_admin', branchId: b.id }
      await decideTimeAsk(tx, boss, q.id, true, null)
      const [rt] = (await tx.execute<{ s: string; m: number }>(sql`select class_start_time s, class_minutes_per_day m from registrations where id = ${r2.id}`)).rows
      check('asks: approved, the registration has the new class time', rt.s === '16:00' && rt.m === 90, JSON.stringify(rt))
      // a course-complete request: "Mark completed" on Requests from Trainers completes the course and closes the request
      const [cq] = (await tx.execute<{ id: string }>(sql`insert into course_complete_requests (branch_id, registration_id, batch_id, requested_by, checks)
        values (${b.id}, ${r2.id}, ${x.id}, ${ut.id}, '{}'::jsonb) returning id`)).rows
      const closed = await closeCompleteAsk(tx, boss, cq.id)
      const [rc] = (await tx.execute<{ s: string; q: string }>(sql`select r.status s, q.status q from registrations r, course_complete_requests q where r.id = ${r2.id} and q.id = ${cq.id}`)).rows
      check('asks: course complete closed by a manager completes the registration', closed.completed && rc.s === 'completed' && rc.q === 'done', JSON.stringify(rc))
      await tx.execute(sql`update registrations set status = 'active' where id = ${r2.id}`)
      const [trole] = (await tx.execute<{ has: boolean }>(sql`select 'registration:complete' = any(permissions) as has from roles where key = 'trainer'`)).rows
      check('a trainer cannot mark a course completed by hand (sends Course complete instead)', !trole?.has)

      // the teaching dashboard: a trainer's own batches; the manager's whole branch (students without a batch, trainers)
      await as(tx, trainer)
      const td = await teachingDash(tx, trainer)
      check('dashboard: the trainer sees only their own classes, no manager parts', !td.manager && td.noBatch === null && td.trainers === null && td.classes.every((c) => c.mine) && td.missed.every((m) => m.mine), JSON.stringify({ c: td.classes.length, m: td.missed.length }))
      await as(tx, am)
      const md = await teachingDash(tx, am)
      check('dashboard: the academic manager sees students without a batch and each trainer’s day', md.manager && md.noBatch !== null && md.trainers !== null && Array.isArray(md.noTrainer), JSON.stringify({ nb: md.noBatch?.total, c: md.classes.length, a: md.absent.length, r: md.ready.length }))
      await tx.execute(sql`reset role`)

      // online batches: the branch's academic manager runs them while no Online Academic Manager covers the branch
      await tx.execute(sql`reset role`)
      const coveredBefore = await onlineCovered(tx, b.id)
      await as(tx, am)
      let ob: { id: string } | null = null
      if (!coveredBefore) {
        ob = await createBatch(tx, am, { name: 'Online ABC', departmentId: dept.id, courseId: cA.id, isOnline: true })
        await setBatchTrainer(tx, am, ob.id, ut.id)
        check('online: no Online Academic Manager for the branch, its own manager runs the online batch', true)
      }
      await tx.execute(sql`reset role`)
      const uo = await mk('onl')
      await tx.execute(sql`insert into user_roles (user_id, role) values (${uo.id}, 'virtual_academic_manager')`)
      check('online: an Online Academic Manager of the branch covers it', await onlineCovered(tx, b.id))
      if (!ob) { await as(tx, { userId: uo.id, role: 'virtual_academic_manager', branchId: b.id }); ob = await createBatch(tx, { userId: uo.id, role: 'virtual_academic_manager', branchId: b.id }, { name: 'Online ABC', departmentId: dept.id, courseId: cA.id, isOnline: true }) }
      await as(tx, am)
      await throws(tx, 'online: now the branch manager cannot change the online batch’s trainer', () => setBatchTrainer(tx, am, ob!.id, null), /Online Academic Manager/)
      await throws(tx, 'online: nor make a new online batch', () => createBatch(tx, am, { name: 'Online 2', departmentId: dept.id, isOnline: true }), /Online Academic Manager/)
      const onl: Actor = { userId: uo.id, role: 'virtual_academic_manager', branchId: b.id }
      await as(tx, onl)
      await setBatchTrainer(tx, onl, ob.id, null)
      check('online: the Online Academic Manager changes it', true)

      // the branches an Online Academic Manager looks after (0179): none picked = every branch; picked = only those
      await tx.execute(sql`reset role`)
      const [b2] = await tx.insert(branches).values({ code: 'CMU', name: 'Class mgmt test 2', status: 'active' }).returning()
      const [u2] = await tx.insert(users).values({ branchId: b2.id, name: 'c2', email: 'c2@cm.test.invalid', passwordHash: 'x' }).returning()
      const [mode] = (await tx.execute<{ id: string }>(sql`select id from lookups where kind = 'class_mode' and lower(trim(value)) = 'online' limit 1`)).rows
      const [onlPerms] = (await tx.execute<{ p: string[] }>(sql`select permissions as p from roles where key = 'virtual_academic_manager'`)).rows
      if (!mode) check('online branches: an Online class mode exists', false)
      else {
        const regOnline = async (c: Actor, n: string, p: string) => { await as(tx, c); return createRegistration(tx, c, { person: { firstName: n, phone: p }, departmentId: dept.id, courseId: cA.id, classModeId: mode.id, totalFee: 1000, enrollmentDate: '2026-09-01' } as never) }
        const o1 = await regOnline(counselor, 'OnlineHere', '9877700011')
        const o2 = await regOnline({ userId: u2.id, role: 'counselor', branchId: b2.id }, 'OnlineThere', '9877700012')
        const sees = async (a: Actor) => {
          await as(tx, a)
          const regs = (await tx.execute<{ id: string }>(sql`select id from registrations where id in (${o1.id}, ${o2.id})`)).rows.map((r) => r.id)
          const bats = (await tx.execute<{ id: string }>(sql`select id from batches where id = ${ob!.id}`)).rows.length
          return { here: regs.includes(o1.id), there: regs.includes(o2.id), batch: bats > 0 }
        }
        const all: Actor = { ...onl, perms: onlPerms.p, onlineBranches: [] }
        const s1 = await sees(all)
        check('online branches: none picked = the online students of every branch', s1.here && s1.there && s1.batch, JSON.stringify(s1))
        const only2: Actor = { ...onl, perms: onlPerms.p, onlineBranches: [b2.id] }
        const s2 = await sees(only2)
        check('online branches: branch 2 picked = only its online students, not the home branch’s', !s2.here && s2.there, JSON.stringify(s2))
        check('online branches: an empty online batch made at home stays visible (to fill it)', s2.batch, JSON.stringify(s2))
        await tx.execute(sql`reset role`)
        await tx.update(users).set({ onlineBranchIds: [b2.id] }).where(sql`id = ${uo.id}`)
        check('online branches: a branch not picked is no longer covered (its own manager runs it)', !(await onlineCovered(tx, b.id)) || (await tx.execute(sql`select 1 from users u join user_roles ur on ur.user_id = u.id where ur.role = 'virtual_academic_manager' and u.id <> ${uo.id} and u.is_active and u.deleted_at is null`)).rows.length > 0)
        check('online branches: the picked branch is covered', await onlineCovered(tx, b2.id))
        await as(tx, am)
        const amSees = (await tx.execute<{ id: string }>(sql`select id from registrations where id = ${o1.id}`)).rows.length
        check('online branches: a branch manager is not limited by it', amSees === 1)
      }
      throw new Rollback()
    })
  } catch (e) { if (!(e instanceof Rollback)) { console.error(e); failed++ } }
  await pool.end()
  console.log(failed ? `\n${failed} FAILED` : '\nall checks passed (rolled back, DB untouched)')
  process.exit(failed ? 1 : 0)
}
main()
