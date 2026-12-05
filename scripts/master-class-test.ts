// Master classes: who a class picks (branches, courses, trainers, status; empty = all), a branch limited to its own
// students, the student's portal list and booking (seat limit, closed, cancel), and the WhatsApp invitation queued
// once per number. Everything runs in ONE transaction that is rolled back (nothing is sent).
import { sql } from 'drizzle-orm'
import { db, pool } from '../lib/db/client'
import { batchMembers, batches, branches, courses, departments, notifications, registrations, users } from '../lib/db/schema'
import { applyTenant, type Actor, type Tx } from '../lib/db/withTenant'
import { createRegistration } from '../modules/registrations/service'
import { addBatchMember, batchCandidates } from '../modules/academics/service'
import {
  checkBooking, listMasterClasses, masterClassOptions, masterClassSeats, myMasterClassRows, previewAudience, removeMasterClass, saveMasterClass, seatsTaken, sendMasterClassWhatsApp,
  setMasterClassOpen, takeSeat, toMyMasterClasses,
} from '../modules/masterclasses/service'

class Rollback extends Error {}
let failed = 0
const check = (n: string, ok: boolean, x = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x ? ' - ' + x : ''}`); if (!ok) failed++ }
const throws = async (n: string, fn: () => Promise<unknown>, re: RegExp) => {
  try { await fn(); check(n, false, 'did not throw') } catch (e) { check(n, re.test(String((e as Error).message)), (e as Error).message) }
}
const system = (tx: Tx) => tx.execute(sql`select set_config('app.is_super', 'true', true), set_config('app.role', 'system', true), set_config('app.person_id', '', true)`)
const day = (plus: number) => new Date(Date.now() + 5.5 * 3600_000 + plus * 864e5).toISOString().slice(0, 10)

async function main() {
  try {
    await db.transaction(async (tx) => {
      const [b] = await tx.insert(branches).values({ code: 'MC1', name: 'techcadd Mcpur' }).returning()
      const [b2] = await tx.insert(branches).values({ code: 'MC2', name: 'techcadd Mcother' }).returning()
      const [u] = await tx.insert(users).values({ branchId: b.id, name: 'mc', email: 'mc@w.test.invalid', passwordHash: 'x' }).returning()
      const [tr] = await tx.insert(users).values({ branchId: b.id, name: 'MC Trainer', email: 'mct@w.test.invalid', passwordHash: 'x' }).returning()
      const [dept] = await tx.select().from(departments).limit(1)
      const [c1] = await tx.insert(courses).values({ departmentId: dept.id, title: 'MC Revit test' }).returning()
      const [c2] = await tx.insert(courses).values({ departmentId: dept.id, title: 'MC Python test' }).returning()
      const head: Actor = { userId: u.id, role: 'super_admin', branchId: null }
      const manager: Actor = { userId: u.id, role: 'branch_manager', branchId: b.id }
      const other: Actor = { userId: u.id, role: 'branch_manager', branchId: b2.id }
      const telecaller: Actor = { userId: u.id, role: 'telecaller', branchId: b.id }

      // students: A (Revit, trainer's batch), B (Python), C (other branch, Revit)
      await applyTenant(tx, manager)
      const rA = await createRegistration(tx, manager, { person: { firstName: 'Aman', phone: '9833300001' }, departmentId: dept.id, courseId: c1.id, totalFee: 100000, enrollmentDate: '2026-10-01' } as never, { quiet: true })
      const rB = await createRegistration(tx, manager, { person: { firstName: 'Bina', phone: '9833300002' }, departmentId: dept.id, courseId: c2.id, totalFee: 100000, enrollmentDate: '2026-10-01' } as never, { quiet: true })
      await applyTenant(tx, other)
      await createRegistration(tx, other, { person: { firstName: 'Chet', phone: '9833300003' }, departmentId: dept.id, courseId: c1.id, totalFee: 100000, enrollmentDate: '2026-10-01' } as never, { quiet: true })
      await system(tx)
      const idOf = (r: unknown) => (r as { id?: string; registrationId?: string }).id ?? (r as { registrationId: string }).registrationId
      const [regA] = await tx.select().from(registrations).where(sql`id = ${idOf(rA)}`)
      const [regB] = await tx.select().from(registrations).where(sql`id = ${idOf(rB)}`)
      const [bt] = await tx.insert(batches).values({ branchId: b.id, name: 'MC batch', departmentId: dept.id, courseId: c1.id, trainerId: tr.id }).returning()
      await tx.insert(batchMembers).values({ batchId: bt.id, registrationId: regA.id, branchId: b.id })
      const studentA: Actor = { userId: u.id, role: 'student', branchId: b.id, personId: regA.personId }
      const studentB: Actor = { userId: u.id, role: 'student', branchId: b.id, personId: regB.personId }

      // who a filter picks
      await applyTenant(tx, head)
      const all = (await previewAudience(tx, head, { branchIds: [b.id, b2.id] })).total
      check('head office: every student of the branches picked', all === 3, String(all))
      check('by course (technology): Revit picks A and C', (await previewAudience(tx, head, { branchIds: [b.id, b2.id], courseIds: [c1.id] })).total === 2)
      check('by branch (location) and course: Mcpur + Revit picks A only', (await previewAudience(tx, head, { branchIds: [b.id], courseIds: [c1.id] })).total === 1)
      check('by trainer: the students of their batches', (await previewAudience(tx, head, { trainerIds: [tr.id] })).total === 1)
      check('several courses at once', (await previewAudience(tx, head, { branchIds: [b.id, b2.id], courseIds: [c1.id, c2.id] })).total === 3)
      check('status: nobody here has completed', (await previewAudience(tx, head, { branchIds: [b.id, b2.id], statuses: ['completed'] })).total === 0)
      await applyTenant(tx, manager)
      check('a branch is limited to its own students, whatever it picks', (await previewAudience(tx, manager, { branchIds: [b2.id] })).total === 2)
      await applyTenant(tx, telecaller)
      await throws('a telecaller has no master classes', () => previewAudience(tx, telecaller, {}), /Forbidden/)

      // what the form offers: each course and trainer with the branches they are in (the form filters by the branches picked)
      await applyTenant(tx, head)
      const opts = await masterClassOptions(tx, head)
      const rev = opts.courses.find((c) => c.id === c1.id), py = opts.courses.find((c) => c.id === c2.id), tt = opts.trainers.find((t) => t.id === tr.id)
      check('a course knows the branches with its students', !!rev && rev.branchIds.includes(b.id) && rev.branchIds.includes(b2.id) && !!py && py.branchIds.length === 1 && py.branchIds[0] === b.id, JSON.stringify({ rev, py }))
      check('a trainer knows the branches they teach in', !!tt && tt.branchIds.length === 1 && tt.branchIds[0] === b.id)
      await applyTenant(tx, other)
      const otherOpts = await masterClassOptions(tx, other)
      check('a branch is offered its own courses and trainers only', !otherOpts.courses.some((c) => c.id === c2.id) && otherOpts.courses.some((c) => c.id === c1.id) && !otherOpts.trainers.some((t) => t.id === tr.id))

      // Batches → Add many: the students who could join, the batch's course first; each added on its own
      await applyTenant(tx, manager)
      const cands = await batchCandidates(tx, manager, bt.id)
      check('add many: lists the students not in the batch (each marked same course or not)', !cands.some((c) => c.registrationId === regA.id) && cands.some((c) => c.registrationId === regB.id && !c.sameCourse), JSON.stringify(cands.map((c) => [c.name, c.sameCourse])))
      check('add many: shows who is in no batch yet', cands.find((c) => c.registrationId === regB.id)?.batches.length === 0)
      await tx.transaction((sp) => addBatchMember(sp, manager, bt.id, regB.id, null))
      check('add many: an added student leaves the list', !(await batchCandidates(tx, manager, bt.id)).some((c) => c.registrationId === regB.id))
      await tx.execute(sql`delete from batch_members where batch_id = ${bt.id} and registration_id = ${regB.id}`)

      // making one
      const base = { title: 'Revit for real projects', instructor: 'Er. Guest', date: day(3), time: '16:00', durationMin: 90, mode: 'online' as const, link: 'https://meet.test/x' }
      await applyTenant(tx, head)
      await throws('offline needs a venue', () => saveMasterClass(tx, head, null, { ...base, mode: 'offline' }), /venue/)
      await throws('a link must be a web address', () => saveMasterClass(tx, head, null, { ...base, link: 'meet.test' }), /https/)
      await throws('not in the past', () => saveMasterClass(tx, head, null, { ...base, date: day(-3) }), /passed/)
      const { id } = await saveMasterClass(tx, head, null, { ...base, branchIds: [b.id, b2.id], courseIds: [c1.id], seats: 1 })
      const listed = (await listMasterClasses(tx, head)).find((m) => m.id === id)
      check('listed with its students and the filter in words', listed?.audience === 2 && listed.courseNames[0] === 'MC Revit test' && listed.branchNames.length === 2, JSON.stringify(listed))
      await applyTenant(tx, manager)
      const seen = (await listMasterClasses(tx, manager)).find((m) => m.id === id)
      check('a branch sees head office’s class (its own students only) but cannot change it', !!seen && !seen.mine && seen.audience === 1, JSON.stringify(seen && { mine: seen.mine, audience: seen.audience }))
      await throws('a branch cannot change head office’s class', () => setMasterClassOpen(tx, manager, id, false), /head office/)

      // the student portal
      await applyTenant(tx, studentA)
      const mineA = await myMasterClassRows(tx, studentA)
      check('the student it is for sees it (no link before booking)', mineA.length === 1 && toMyMasterClasses(mineA, new Map())[0].link === null)
      await applyTenant(tx, studentB)
      check('a student of another course does not', (await myMasterClassRows(tx, studentB)).length === 0)
      await throws('and cannot book it', () => checkBooking(tx, studentB, id, true), /not for your course/)
      await applyTenant(tx, studentA)
      const reg = await checkBooking(tx, studentA, id, true)
      await system(tx)
      await takeSeat(tx, studentA, id, reg!)
      await takeSeat(tx, studentA, id, reg!) // twice: still one seat
      check('one seat, counted', (await seatsTaken(tx, [id])).get(id) === 1)
      await applyTenant(tx, studentA)
      const after = toMyMasterClasses(await myMasterClassRows(tx, studentA), new Map([[id, 1]]))[0]
      check('booked: the link shows, no seat left', after.booked && after.link === 'https://meet.test/x' && after.seatsLeft === 0, JSON.stringify(after))
      await applyTenant(tx, head)
      check('the panel lists who booked', (await masterClassSeats(tx, head, id)).length === 1)

      // the seat limit (a second student of the class: same branch, Revit)
      await applyTenant(tx, manager)
      const rD = await createRegistration(tx, manager, { person: { firstName: 'Dev', phone: '9833300004' }, departmentId: dept.id, courseId: c1.id, totalFee: 100000, enrollmentDate: '2026-10-01' } as never, { quiet: true })
      await system(tx)
      const [regD] = await tx.select().from(registrations).where(sql`id = ${idOf(rD)}`)
      const studentD: Actor = { userId: u.id, role: 'student', branchId: b.id, personId: regD.personId }
      await throws('no seat left', () => takeSeat(tx, studentD, id, regD.id), /all seats/)
      await applyTenant(tx, head)
      await setMasterClassOpen(tx, head, id, false)
      await applyTenant(tx, studentD)
      await throws('booking closed', () => checkBooking(tx, studentD, id, true), /closed/)
      await applyTenant(tx, studentA)
      await checkBooking(tx, studentA, id, false)
      check('cancelling gives the seat back', (await myMasterClassRows(tx, studentA))[0].booked === false)

      // WhatsApp: queued once per number for the students who have not booked (whether WhatsApp is on depends on Settings)
      await applyTenant(tx, head)
      try {
        const r1 = await sendMasterClassWhatsApp(tx, head, id, 'https://panel.test')
        const again = await sendMasterClassWhatsApp(tx, head, id, 'https://panel.test')
        await system(tx)
        const q = await tx.select().from(notifications).where(sql`dedupe_key like ${`wa:master_class:${id}:%`}`)
        check('invitation queued for each student it is for, once', r1.queued + r1.off === 3 && again.queued === 0 && q.length === r1.queued, JSON.stringify({ r1, again, q: q.length }))
        check('the message is the approved template, filled in', !q.length || (q[0].body.includes('Revit for real projects') && q[0].body.includes('https://panel.test/?tab=masterclass') && q[0].params?.length === 6), q[0]?.body)
      } catch (e) {
        check('WhatsApp off here: the send says so', /WhatsApp is off/.test((e as Error).message), (e as Error).message)
      }

      await applyTenant(tx, manager)
      await throws('a branch cannot remove head office’s class', () => removeMasterClass(tx, manager, id), /head office/)
      await applyTenant(tx, head)
      await removeMasterClass(tx, head, id)
      check('removed: gone from the list', !(await listMasterClasses(tx, head)).some((m) => m.id === id))
      throw new Rollback()
    })
  } catch (e) {
    if (!(e instanceof Rollback)) { console.error(e); failed++ }
  }
  await pool.end()
  console.log(failed ? `\n${failed} FAILED` : '\nALL PASS')
  process.exit(failed ? 1 : 0)
}
main()
