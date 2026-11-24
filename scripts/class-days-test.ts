// Class attendance exceptions: a student on leave (L), a holiday with a remark (not a class day), and a stand-in
// trainer for a day the batch's trainer is away - against the real DB in ONE rolled-back transaction, each step as the
// person doing it (row-level security on).
import { sql } from 'drizzle-orm'
import { db, pool } from '../lib/db/client'
import { branches, courses, departments, users } from '../lib/db/schema'
import { applyTenant, type Actor, type Tx } from '../lib/db/withTenant'
import { addBatchMember, batchRoster, createBatch, createSession, listBatches, markAttendance } from '../modules/academics/service'
import { removeHoliday, setHoliday, setStandIn } from '../modules/academics/class-days'
import { todayIST } from '../lib/ist'
import { createRegistration } from '../modules/registrations/service'
import { setDayTopics } from '../modules/teaching/service'
import { attendanceGrid } from '../modules/teaching/bulk-attendance'

class Rollback extends Error {}
let failed = 0
const check = (n: string, ok: boolean, x = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x ? ' - ' + x : ''}`); if (!ok) failed++ }
async function throws(tx: Tx, name: string, fn: () => Promise<unknown>, match: RegExp) {
  await tx.execute(sql`savepoint sp`)
  try { await fn(); check(name, false, 'expected error') }
  catch (e) { await tx.execute(sql`rollback to savepoint sp`); const m = `${String(e)} ${String((e as { cause?: unknown }).cause ?? '')}`; check(name, match.test(m), m.slice(0, 120)) }
}
const as = async (tx: Tx, a: Actor) => { await tx.execute(sql`reset role`); await applyTenant(tx, a) }
const addDays = (day: string, n: number) => { const d = new Date(`${day}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }

async function main() {
  try {
    await db.transaction(async (tx) => {
      const [b] = await tx.insert(branches).values({ code: 'CDT', name: 'Class days test', status: 'active' }).returning()
      const mk = async (name: string) => (await tx.insert(users).values({ branchId: b.id, name, email: `${name}@cd.test.invalid`, passwordHash: 'x' }).returning())[0]
      const [ua, ut, ut2, uh] = [await mk('cd-am'), await mk('cd-tr'), await mk('cd-tr2'), await mk('cd-ho')]
      await tx.execute(sql`insert into user_roles (user_id, role) values (${ut.id}, 'trainer'), (${ut2.id}, 'trainer')`)
      const [dept] = await tx.select().from(departments).limit(1)
      const [c] = await tx.insert(courses).values({ departmentId: dept.id, title: 'CD course', fee: 1000 } as never).returning()
      const t1 = (await tx.execute<{ id: string }>(sql`insert into course_topics (course_id, title, sort_order) values (${c.id}, 'T1', 1) returning id`)).rows[0].id
      const am: Actor = { userId: ua.id, role: 'academic_manager', branchId: b.id }
      const trainer: Actor = { userId: ut.id, role: 'trainer', branchId: b.id }
      const other: Actor = { userId: ut2.id, role: 'trainer', branchId: b.id }
      const ho: Actor = { userId: uh.id, role: 'super_admin', branchId: b.id }
      const counselor: Actor = { userId: ua.id, role: 'counselor', branchId: b.id }

      await as(tx, am)
      const x = await createBatch(tx, am, { name: 'CD Mon-Fri', departmentId: dept.id, courseId: c.id, trainerId: ut.id, days: [1, 2, 3, 4, 5], startTime: '09:00', endTime: '10:00', room: 'CD 1' })
      const y = await createBatch(tx, am, { name: 'CD other', departmentId: dept.id, courseId: c.id, trainerId: ut2.id, days: [1, 2, 3, 4, 5], startTime: '11:00', endTime: '12:00', room: 'CD 2' })
      await as(tx, counselor)
      const reg = (n: string, p: string) => createRegistration(tx, counselor, { person: { firstName: n, phone: p }, departmentId: dept.id, courseId: c.id, totalFee: 1000, enrollmentDate: '2026-09-01', joiningDate: '2026-09-01' } as never)
      const r1 = await reg('Leaver', '9877711001'), r2 = await reg('Stayer', '9877711002'), r3 = await reg('Elsewhere', '9877711003')
      await as(tx, am)
      for (const r of [r1, r2]) await addBatchMember(tx, am, x.id, r.id)
      await addBatchMember(tx, am, y.id, r3.id)
      const roll = async (a: Actor, day?: string) => Object.fromEntries((await batchRoster(tx, a, x.id, day)).rows.map((r) => [r.registrationId, r]))

      // ---- leave
      await as(tx, trainer)
      const before = await roll(trainer)
      const s = await createSession(tx, trainer, { batchId: x.id, sessionDate: '2026-10-05' })
      await markAttendance(tx, trainer, s.id, [{ registrationId: r1.id, present: false, leave: true }, { registrationId: r2.id, present: false }])
      const after = await roll(trainer, '2026-10-05')
      check('leave: the day is not a class day for the student on leave', after[r1.id].classDays === before[r1.id].classDays - 1 && after[r1.id].markedDays === 0, `${before[r1.id].classDays} -> ${after[r1.id].classDays}`)
      check('leave: an absent classmate still has the day', after[r2.id].classDays === before[r2.id].classDays && after[r2.id].markedDays === 1)
      check('leave: the roster shows L for that day', after[r1.id].leave === true && after[r1.id].present === false && after[r2.id].leave === false)
      await tx.execute(sql`reset role`)
      const v = (await tx.execute<{ sessions_total: number }>(sql`select sessions_total from v_attendance_pct where registration_id = ${r1.id}`)).rows[0]
      check('leave: the marked-classes % leaves it out too', v.sessions_total === 0, JSON.stringify(v))
      await as(tx, trainer)
      await throws(tx, 'leave: changing an earlier day’s L needs "Change attendance"', () => markAttendance(tx, trainer, s.id, [{ registrationId: r1.id, present: true }]), /Change attendance/)
      await throws(tx, 'leave: a student cannot be present and on leave (the database refuses it)', () => tx.execute(sql`update attendance set present = true, on_leave = true where registration_id = ${r1.id}`), /attendance_leave_not_present/)
      const g = await attendanceGrid(tx, trainer, x.id, '2026-10-05', '2026-10-06')
      check('leave: the bulk grid shows L', g.marks['2026-10-05'][r1.id] === 'L' && g.marks['2026-10-05'][r2.id] === 'A')

      // ---- holiday
      await throws(tx, 'holiday: a trainer cannot set one (Attendance → Holidays)', () => setHoliday(tx, trainer, { batchId: x.id, day: '2026-10-06', scope: 'branch', remark: 'Diwali' }), /Forbidden/)
      await as(tx, ho)
      await throws(tx, 'holiday: a remark is needed', () => setHoliday(tx, ho, { batchId: x.id, day: '2026-10-06', scope: 'branch', remark: ' ' }), /remark/)
      const hid = await setHoliday(tx, ho, { batchId: x.id, day: '2026-10-06', scope: 'branch', remark: 'Diwali' })
      await as(tx, trainer)
      const hol = await roll(trainer, '2026-10-06')
      check('holiday: not a class day for anyone of the branch', hol[r2.id].classDays === after[r2.id].classDays - 1 && hol[r1.id].classDays === after[r1.id].classDays - 1)
      const day = (await batchRoster(tx, trainer, x.id, '2026-10-06')).day
      check('holiday: the day shows its remark', day?.holiday?.remark === 'Diwali' && day.holiday.scope === 'branch')
      const s6 = await createSession(tx, trainer, { batchId: x.id, sessionDate: '2026-10-06' })
      await throws(tx, 'holiday: no attendance is marked on it', () => markAttendance(tx, trainer, s6.id, [{ registrationId: r2.id, present: true }]), /holiday \(Diwali\)/)
      const g2 = await attendanceGrid(tx, trainer, x.id, '2026-10-05', '2026-10-06')
      check('holiday: the bulk grid shows it', g2.days.find((d) => d.date === '2026-10-06')?.holiday === 'Diwali' && !g2.days.find((d) => d.date === '2026-10-05')?.holiday)
      await as(tx, am)
      const amTick: Actor = { ...am, perms: ['attendance:holiday', 'batch:read', 'batch:all'] }
      await throws(tx, 'holiday: only head office sets one for every branch', () => setHoliday(tx, amTick, { batchId: x.id, day: '2026-10-07', scope: 'all', remark: 'National holiday' }), /head office/)
      await setHoliday(tx, amTick, { batchId: y.id, day: '2026-10-07', scope: 'batch', remark: 'Lab repair' })
      const other7 = (await batchRoster(tx, am, x.id, '2026-10-07')).day
      check('holiday: one batch’s holiday leaves the other batches as they are', other7?.holiday === null)
      await as(tx, ho)
      await removeHoliday(tx, ho, hid)
      await as(tx, trainer)
      check('holiday: taken off, the day counts again', (await roll(trainer))[r2.id].classDays === after[r2.id].classDays)

      // ---- stand-in trainer
      const today = todayIST()
      await as(tx, other)
      await throws(tx, 'stand-in: another trainer cannot open the batch', () => batchRoster(tx, other, x.id, today), /not your batch/)
      await throws(tx, 'stand-in: a trainer cannot set one (Attendance → Stand-in trainer)', () => setStandIn(tx, other, { batchId: x.id, day: today, trainerId: ut2.id }), /Forbidden/)
      await as(tx, ho)
      await throws(tx, 'stand-in: not the batch’s own trainer', () => setStandIn(tx, ho, { batchId: x.id, day: today, trainerId: ut.id }), /own trainer/)
      await throws(tx, 'stand-in: only a trainer', () => setStandIn(tx, ho, { batchId: x.id, day: today, trainerId: ua.id }), /active trainer/)
      await setStandIn(tx, ho, { batchId: x.id, day: today, trainerId: ut2.id, note: 'trainer on leave' })
      await as(tx, other)
      const mine = await listBatches(tx, other, 'mine')
      check('stand-in: the class is in their My Classes, with the day', mine.some((m) => m.id === x.id && m.standIn?.includes(today)) && mine.some((m) => m.id === y.id && !m.standIn))
      const ro = await batchRoster(tx, other, x.id, today)
      check('stand-in: they open that day’s class, which shows who takes it', ro.day?.standIn?.name === 'cd-tr2' && ro.day.standIn.note === 'trainer on leave')
      await setDayTopics(tx, other, x.id, today, [t1], null)
      await markAttendance(tx, other, ro.sessionId!, [{ registrationId: r1.id, present: true }, { registrationId: r2.id, present: false, leave: true }])
      const by = (await tx.execute<{ n: number }>(sql`select count(*)::int n from attendance where session_id = ${ro.sessionId} and marked_by = ${ut2.id}`)).rows[0].n
      check('stand-in: they mark that day’s attendance and topics', by === 2)
      await throws(tx, 'stand-in: only that day', () => batchRoster(tx, other, x.id, addDays(today, -3)), /not your batch on that day/)
      await as(tx, ho)
      await setHoliday(tx, ho, { batchId: x.id, day: addDays(today, 2), scope: 'batch', remark: 'Gurpurab' })
      await throws(tx, 'stand-in: not on a holiday', () => setStandIn(tx, ho, { batchId: x.id, day: addDays(today, 2), trainerId: ut2.id }), /holiday/)
      await setStandIn(tx, ho, { batchId: x.id, day: today, trainerId: null })
      await as(tx, other)
      await throws(tx, 'stand-in: taken away, the class is closed to them again', () => batchRoster(tx, other, x.id, today), /not your batch/)
      check('stand-in: their marks stay on record', (await tx.execute<{ n: number }>(sql`select count(*)::int n from attendance where session_id = ${ro.sessionId}`)).rows[0].n === 2)
      throw new Rollback()
    })
  } catch (e) {
    if (!(e instanceof Rollback)) { console.error(e); failed++ }
  } finally {
    await pool.end()
  }
  console.log(failed ? `\n${failed} FAILED` : '\nall passed (rolled back)')
  process.exit(failed ? 1 : 0)
}
main()
