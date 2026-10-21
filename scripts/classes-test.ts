// My Classes / Class Management, tests with files seen by the batch's students, and capstone approval — against the
// real DB in ONE rolled-back transaction, each step as the person doing it (row-level security on).
import { eq, sql } from 'drizzle-orm'
import { db, pool } from '../lib/db/client'
import { branches, departments, users } from '../lib/db/schema'
import { applyTenant, type Actor, type Tx } from '../lib/db/withTenant'
import { addAssessment, addBatchMember, approveCapstone, createBatch, listBatches } from '../modules/academics/service'
import { createRegistration } from '../modules/registrations/service'
import { addTestFile, batchTeaching, createTest, saveTestMarks, testFile } from '../modules/teaching/service'
import { myStudy } from '../modules/portal/study'

class Rollback extends Error {}
let failed = 0
const check = (n: string, ok: boolean, x = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x ? ' - ' + x : ''}`); if (!ok) failed++ }
async function throws(tx: Tx, name: string, fn: () => Promise<unknown>, match: RegExp) {
  await tx.execute(sql`savepoint sp`)
  try { await fn(); check(name, false, 'expected error') }
  catch (e) { await tx.execute(sql`rollback to savepoint sp`); check(name, match.test(String(e)), String(e).slice(0, 110)) }
}
const as = async (tx: Tx, a: Actor) => { await tx.execute(sql`reset role`); await applyTenant(tx, a) }
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF')

async function main() {
  try {
    await db.transaction(async (tx) => {
      const [b] = await tx.insert(branches).values({ code: 'CLS', name: 'Classes test', status: 'active' }).returning()
      const mk = async (name: string) => (await tx.insert(users).values({ branchId: b.id, name, email: `${name}@classes.test.invalid`, passwordHash: 'x' }).returning())[0]
      const [ua, ut, us1, us2] = [await mk('am'), await mk('tr'), await mk('st1'), await mk('st2')]
      const [dept] = await tx.select().from(departments).limit(1)
      const am: Actor = { userId: ua.id, role: 'academic_manager', branchId: b.id }
      const trainer: Actor = { userId: ut.id, role: 'trainer', branchId: b.id }
      const counselor: Actor = { userId: ua.id, role: 'counselor', branchId: b.id }
      await as(tx, am)
      const mine = await createBatch(tx, am, { name: 'AM own batch', departmentId: dept.id, trainerId: ua.id, capacity: 10 })
      const theirs = await createBatch(tx, am, { name: 'Trainer batch', departmentId: dept.id, trainerId: ut.id, capacity: 10 })
      check('My Classes: the academic manager sees only the batch they teach', (await listBatches(tx, am, 'mine')).map((x) => x.id).join() === mine.id)
      check('Class Management: the batches other trainers teach', (await listBatches(tx, am, 'others')).some((x) => x.id === theirs.id) && !(await listBatches(tx, am, 'others')).some((x) => x.id === mine.id))
      await as(tx, trainer)
      check('a trainer sees only their own batch, whatever is asked', (await listBatches(tx, trainer, 'others')).every((x) => x.id === theirs.id))

      // two students: one in the trainer's batch, one not
      await as(tx, counselor)
      const r1 = await createRegistration(tx, counselor, { person: { firstName: 'In', phone: '9866600001' }, departmentId: dept.id, totalFee: 100000, enrollmentDate: '2026-07-01' })
      const r2 = await createRegistration(tx, counselor, { person: { firstName: 'Out', phone: '9866600002' }, departmentId: dept.id, totalFee: 100000, enrollmentDate: '2026-07-01' })
      await as(tx, am)
      await addBatchMember(tx, am, theirs.id, r1.id)
      await addBatchMember(tx, am, mine.id, r2.id)

      // a test with a file, marked
      await as(tx, trainer)
      const t = await createTest(tx, trainer, theirs.id, { title: 'Unit test 1', date: '2026-10-01', maxScore: 50 })
      const f = await addTestFile(tx, trainer, t.id, { fileName: 'paper.pdf', bytes: PDF })
      await saveTestMarks(tx, trainer, t.id, [{ registrationId: r1.id, score: 42 }])
      check('the trainer sees the test with its file', (await batchTeaching(tx, trainer, theirs.id)).tests.some((x) => x.id === t.id && x.files.some((y) => y.name === 'paper.pdf')))
      await throws(tx, 'a file that is not a PDF or picture is refused', () => addTestFile(tx, trainer, t.id, { fileName: 'x.exe', bytes: Buffer.from('MZ....') }), /PDF or a picture/)

      // the students
      await tx.execute(sql`reset role`)
      const person = async (reg: string, user: string) => (await tx.execute<{ id: string }>(sql`update persons set user_id = ${user} from registrations r where r.id = ${reg} and persons.id = r.person_id returning persons.id`)).rows[0].id
      const s1: Actor = { userId: us1.id, role: 'student', branchId: b.id, personId: await person(r1.id, us1.id) } as Actor
      const s2: Actor = { userId: us2.id, role: 'student', branchId: b.id, personId: await person(r2.id, us2.id) } as Actor
      await as(tx, s1)
      const st = (await myStudy(tx, s1)).find((x) => x.registrationId === r1.id)!
      const seen = st.tests.find((x) => x.id === t.id)
      check('the student sees the test, their marks and its file', !!seen && seen.score === 42 && seen.maxScore === 50 && seen.files.some((x) => x.name === 'paper.pdf'))
      check('... and can download the file', !!(await testFile(tx, f.id)))
      await as(tx, s2)
      check('a student of another batch sees neither the test nor its file', !(await myStudy(tx, s2)).some((x) => x.tests.some((y) => y.id === t.id)) && !(await testFile(tx, f.id)))

      // the capstone: the trainer of the batch, or the academic manager (every batch); not a trainer of another batch
      await as(tx, am)
      const cap1 = await addAssessment(tx, am, { registrationId: r1.id, kind: 'capstone', title: 'Library app', tools: 'React' })
      const cap2 = await addAssessment(tx, am, { registrationId: r2.id, kind: 'capstone', title: 'Shop site', tools: 'Next.js' })
      await as(tx, trainer)
      await throws(tx, 'a trainer cannot approve the project of a student outside their batches', () => approveCapstone(tx, trainer, cap2.id), /not in your batch/)
      check('the trainer approves their own student’s project', !!(await approveCapstone(tx, trainer, cap1.id))?.approvedAt)
      await as(tx, am)
      check('the academic manager approves any student’s project', !!(await approveCapstone(tx, am, cap2.id))?.approvedAt)
      void eq
      throw new Rollback()
    })
  } catch (e) { if (!(e instanceof Rollback)) { console.error(e); failed++ } }
  await pool.end()
  console.log(failed ? `\n${failed} FAILED` : '\nall checks passed (rolled back, DB untouched)')
  process.exitCode = failed ? 1 : 0
}
main()
