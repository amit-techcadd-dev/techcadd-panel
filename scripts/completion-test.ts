// Course completion against the real DB in ONE rolled-back transaction: syllabus covered + certificate issued
// (+ internship letter when picked at admission) => the registration completes; a manager can mark one by hand.
import { eq, sql } from 'drizzle-orm'
import { db, pool } from '../lib/db/client'
import { branches, courses, departments, registrations, users } from '../lib/db/schema'
import { applyTenant, type Actor, type Tx } from '../lib/db/withTenant'
import { addBatchMember, createBatch } from '../modules/academics/service'
import { createRegistration, transitionRegistration } from '../modules/registrations/service'
import { completeIfDone, completeOver, completionStatus, markCompleted } from '../modules/registrations/completion'
import { batchTeaching, markMyTopic, setTopicCovered } from '../modules/teaching/service'

class Rollback extends Error {}
let failed = 0
const check = (n: string, ok: boolean, x = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x ? ' - ' + x : ''}`); if (!ok) failed++ }
async function throws(tx: Tx, name: string, fn: () => Promise<unknown>, match?: RegExp) {
  await tx.execute(sql`savepoint sp`)
  try { await fn(); check(name, false, 'expected error') }
  catch (e) { await tx.execute(sql`rollback to savepoint sp`); const msg = String(e); check(name, !match || match.test(msg), match ? msg.slice(0, 110) : '') }
}

async function main() {
  try {
    await db.transaction(async (tx) => {
      const [a] = await tx.insert(branches).values({ code: 'CP1', name: 'Completion A' }).returning()
      const [u] = await tx.insert(users).values({ branchId: a.id, name: 'm', email: 'm@completion.test.invalid', passwordHash: 'x' }).returning()
      await tx.execute(sql`insert into user_roles (user_id, role) values (${u.id}, 'trainer')`)
      const [dept] = await tx.select().from(departments).limit(1)
      const [course] = await tx.insert(courses).values({ departmentId: dept.id, title: 'Completion Course', baseFee: 0 } as typeof courses.$inferInsert).returning()
      const mgr: Actor = { userId: u.id, role: 'branch_manager', branchId: a.id }
      const counselor: Actor = { ...mgr, role: 'counselor' }
      await applyTenant(tx, mgr)
      const status = async (id: string) => (await tx.select({ s: registrations.status }).from(registrations).where(eq(registrations.id, id)))[0].s

      const reg = await createRegistration(tx, counselor, { person: { firstName: 'Done', phone: '9877700001' }, departmentId: dept.id, courseId: course.id, totalFee: 1000, enrollmentDate: '2026-10-01' })
      const batch = await createBatch(tx, mgr, { name: 'Completion batch', departmentId: dept.id, trainerId: u.id, capacity: 5 })
      await addBatchMember(tx, mgr, batch.id, reg.id)

      let c = (await completionStatus(tx, mgr, reg.id))!
      check('no syllabus: not ready, says so', !c.ready && c.missing.some((m) => /No syllabus/.test(m)), c.missing.join(' | '))

      // set-up: a syllabus (only head office writes the live syllabus, so it is added as the owner here)
      await tx.execute(sql`reset role`)
      const topics = (await tx.execute<{ id: string }>(sql`insert into course_topics (course_id, title, sort_order) values (${course.id}, 'One', 1), (${course.id}, 'Two', 2) returning id`)).rows
      await applyTenant(tx, mgr)
      await tx.execute(sql`insert into batch_topics (batch_id, topic_id, branch_id, covered_on) values (${batch.id}, ${topics[0].id}, ${a.id}, '2026-10-05')`)
      c = (await completionStatus(tx, mgr, reg.id))!
      check('ticked by the trainer only: not complete yet (0 of 2)', c.syllabus.covered === 0 && !c.syllabus.done)

      // the student ticks it too, in their portal: complete, and locked for both
      await tx.execute(sql`reset role`)
      const [su] = (await tx.execute<{ id: string }>(sql`insert into users (branch_id, name, email, password_hash) values (${a.id}, 'Done', 'done-student@completion.test.invalid', 'x') returning id`)).rows
      const [pr] = (await tx.execute<{ person_id: string }>(sql`update persons set user_id = ${su.id} from registrations r where r.id = ${reg.id} and persons.id = r.person_id returning persons.id as person_id`)).rows
      const student: Actor = { userId: su.id, role: 'student', branchId: a.id, personId: pr.person_id } as Actor
      await applyTenant(tx, student)
      await markMyTopic(tx, student, reg.id, topics[0].id, true)
      await throws(tx, 'the student cannot untick a topic the trainer ticked too (locked)', () => markMyTopic(tx, student, reg.id, topics[0].id, false), /Locked/)
      await markMyTopic(tx, student, reg.id, topics[1].id, true)
      await markMyTopic(tx, student, reg.id, topics[1].id, false)
      check('... but can untick one the trainer has not ticked yet', (await tx.execute(sql`select 1 from student_topics where registration_id = ${reg.id} and topic_id = ${topics[1].id}`)).rows.length === 0)
      await tx.execute(sql`reset role`)
      await applyTenant(tx, mgr)
      await throws(tx, 'the trainer cannot untick a topic a student confirmed (locked)', () => setTopicCovered(tx, mgr, batch.id, topics[0].id, null), /Locked/)
      await tx.execute(sql`update batches set course_id = ${course.id} where id = ${batch.id}`)
      const bt = await batchTeaching(tx, mgr, batch.id)
      check('the trainer sees it confirmed and locked', bt.topics[0].confirmed === 1 && bt.topics[0].locked && !bt.topics[1].locked)
      c = (await completionStatus(tx, mgr, reg.id))!
      check('half the syllabus: 1 of 2 complete', c.syllabus.covered === 1 && c.syllabus.total === 2 && !c.syllabus.done)

      await tx.execute(sql`insert into batch_topics (batch_id, topic_id, branch_id, covered_on) values (${batch.id}, ${topics[1].id}, ${a.id}, '2026-10-06')`)
      await tx.execute(sql`reset role`)
      await applyTenant(tx, student)
      await markMyTopic(tx, student, reg.id, topics[1].id, true)
      await tx.execute(sql`reset role`)
      await applyTenant(tx, mgr)
      check('syllabus done but no certificate: stays active', (await completeIfDone(tx, mgr, [reg.id])).length === 0 && (await status(reg.id)) === 'active')

      await tx.execute(sql`insert into certificates (cert_no, branch_id, registration_id, verification_hash) values ('CERT-CP1-T-1', ${a.id}, ${reg.id}, repeat('b', 64))`)
      await tx.execute(sql`update registrations set internship_completion = true where id = ${reg.id}`)
      c = (await completionStatus(tx, mgr, reg.id))!
      check('internship completion picked at admission: still missing', !c.ready && c.internship.needs === 'completion' && !c.internship.done)
      await tx.execute(sql`update registrations set internship_completion = false where id = ${reg.id}`)

      check('syllabus + certificate: completes', (await completeIfDone(tx, mgr, [reg.id, null])).length === 1 && (await status(reg.id)) === 'completed')
      check('a completed one is not completed twice', (await completeIfDone(tx, mgr, [reg.id])).length === 0)
      const [ev] = (await tx.execute<{ to_status: string; note: string }>(sql`select to_status::text, note from registration_events where registration_id = ${reg.id} and to_status = 'completed' limit 1`)).rows
      check('the change is in the registration history', ev?.to_status === 'completed' && /syllabus covered/.test(ev.note))

      // by hand
      const reg2 = await createRegistration(tx, counselor, { person: { firstName: 'Manual', phone: '9877700002' }, departmentId: dept.id, totalFee: 1000, enrollmentDate: '2026-10-01' })
      await throws(tx, 'a counselor cannot mark a course completed', () => markCompleted(tx, counselor, { registrationId: reg2.id, note: 'done' }), /Forbidden/)
      await throws(tx, 'a reason is needed', () => markCompleted(tx, mgr, { registrationId: reg2.id, note: '' }), /why/)
      const m = await markCompleted(tx, mgr, { registrationId: reg2.id, note: 'Finished outside the panel' })
      check('manager marks it completed; what was missing is kept', (await status(reg2.id)) === 'completed' && m.missing.length > 0)
      await throws(tx, 'cannot mark a completed one again', () => markCompleted(tx, mgr, { registrationId: reg2.id, note: 'again' }), /cannot be marked/)

      // end date over + certificate issued: completed, whatever else is open
      const mk = async (n: number, end: string, cert: 'ok' | 'revoked' | null, st = 'active') => {
        const r = await createRegistration(tx, counselor, { person: { firstName: `Over${n}`, phone: `987770001${n}` }, departmentId: dept.id, totalFee: 1000, enrollmentDate: '2026-01-01' })
        await tx.execute(sql`update registrations set expected_end_date = ((now() at time zone 'Asia/Kolkata')::date + ${end}::interval)::date, status = ${st}::registration_status where id = ${r.id}`)
        if (cert) await tx.execute(sql`insert into certificates (cert_no, branch_id, registration_id, verification_hash, is_revoked) values (${`CERT-CP1-O-${n}`}, ${a.id}, ${r.id}, repeat(${String(n)}, 64), ${cert === 'revoked'})`)
        return r.id
      }
      const over = await mk(1, '-5 days', 'ok'), today = await mk(2, '0 days', 'ok'), atIssue = await mk(3, '-1 days', 'ok')
      const later = await mk(4, '1 days', 'ok'), noCert = await mk(5, '-5 days', null), revoked = await mk(6, '-5 days', 'revoked'), held = await mk(7, '-5 days', 'ok', 'on_hold')
      check('at the issue: end date over + certificate completes', (await completeIfDone(tx, mgr, [atIssue, later, noCert, revoked, held])).join() === atIssue)
      await tx.execute(sql`reset role`)
      await tx.execute(sql`set local role techcadd_app`)
      await tx.execute(sql`select set_config('app.is_super', 'true', true), set_config('app.role', 'system', true)`)
      while (await completeOver(tx)) { /* every batch */ }
      check('the sweep completes those over (yesterday and today)', (await status(over)) === 'completed' && (await status(today)) === 'completed')
      check('end date still to come, no certificate, revoked: stay active', (await status(later)) === 'active' && (await status(noCert)) === 'active' && (await status(revoked)) === 'active')
      check('on hold stays on hold', (await status(held)) === 'on_hold')
      const [oe] = (await tx.execute<{ n: number; by: string | null }>(sql`select count(*)::int as n, max(by_user::text) as by from registration_events where registration_id = ${over} and to_status = 'completed' and at <= now()`)).rows
      check('once in the history, by the panel itself', oe.n === 1 && oe.by === null)

      // a completed one changed by a manager stays as they set it
      await applyTenant(tx, mgr)
      await throws(tx, 'a counselor cannot change a completed one', () => transitionRegistration(tx, counselor, { registrationId: over, to: 'active', note: 'again' }), /Forbidden/)
      await throws(tx, 'changing a completed one needs a reason', () => transitionRegistration(tx, mgr, { registrationId: over, to: 'active' }), /reason/)
      await transitionRegistration(tx, mgr, { registrationId: over, to: 'active', note: 'Extra classes' })
      await transitionRegistration(tx, mgr, { registrationId: today, to: 'on_hold', note: 'Will be back' })
      await completeIfDone(tx, mgr, [over])
      await tx.execute(sql`select set_config('app.is_super', 'true', true), set_config('app.role', 'system', true)`)
      while (await completeOver(tx)) { /* every batch */ }
      check('reopened: not completed again by itself', (await status(over)) === 'active' && (await status(today)) === 'on_hold')
      await applyTenant(tx, mgr)
      await markCompleted(tx, mgr, { registrationId: over, note: 'Done now' })
      check('... but a manager can complete it again', (await status(over)) === 'completed')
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
