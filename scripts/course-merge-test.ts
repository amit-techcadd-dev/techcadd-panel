// Course duration (in its own unit) and merging duplicate courses, against the real DB in ONE rolled-back transaction.
import { eq, sql } from 'drizzle-orm'
import { db, pool } from '../lib/db/client'
import { branches, certificates, courses, courseTopics, departments, users } from '../lib/db/schema'
import { applyTenant, type Actor, type Tx } from '../lib/db/withTenant'
import { certHash } from '../lib/certificate-hash'
import { durationLabel, weeksOf } from '../lib/course-duration'
import { createCourse, listCourses, mergeCourses, updateCourseDetails } from '../modules/catalog/service'
import { verifyCertificateIn } from '../modules/certificates/service'
import { certificateForEdit, editCertificate } from '../modules/certificates/edit'
import { createRegistration } from '../modules/registrations/service'

class Rollback extends Error {}
let failed = 0
const check = (n: string, ok: boolean, x = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x ? ' - ' + x : ''}`); if (!ok) failed++ }
async function throws(tx: Tx, name: string, fn: () => Promise<unknown>, match?: RegExp) {
  await tx.execute(sql`savepoint sp`)
  try { await fn(); check(name, false, 'expected error') }
  catch (e) {
    await tx.execute(sql`rollback to savepoint sp`)
    const msg = String(e) + ' ' + String((e as { cause?: unknown }).cause ?? '')
    check(name, !match || match.test(msg), match ? msg.slice(0, 110).replace(/\s+/g, ' ') : '')
  }
}

async function main() {
  check('labels', durationLabel(3, 'months') === '3 months' && durationLabel(1, 'month' + 's') === '1 month' && durationLabel(120, 'hours') === '120 hours' && durationLabel(null, 'days') === null)
  check('weeks from each unit', weeksOf(120, 'hours') === 10 && weeksOf(45, 'days') === 7 && weeksOf(3, 'months') === 13 && weeksOf(8, 'weeks') === 8)
  try {
    await db.transaction(async (tx) => {
      const [b] = await tx.insert(branches).values({ code: 'CM1', name: 'Merge A' }).returning()
      const [u] = await tx.insert(users).values({ branchId: b.id, name: 'm', email: 'm@merge.test.invalid', passwordHash: 'x' }).returning()
      const [u2] = await tx.insert(users).values({ branchId: b.id, name: 'c', email: 'c@merge.test.invalid', passwordHash: 'x' }).returning()
      const [dept, dept2] = await tx.select().from(departments).limit(2)
      const sup: Actor = { userId: u.id, role: 'super_admin', branchId: b.id }
      const counselor: Actor = { userId: u2.id, role: 'counselor', branchId: b.id }
      const t = Date.now()
      await applyTenant(tx, sup)
      const keep = await createCourse(tx, sup, { departmentId: dept.id, title: `Web Design ${t}`, baseFee: 100, durationValue: 3, durationUnit: 'months' })
      check('a course keeps its duration as set, and the weeks for the schedule', keep.durationValue === 3 && keep.durationUnit === 'months' && keep.durationWeeks === 13)
      const dup = await createCourse(tx, sup, { departmentId: dept.id, title: `Website Designing ${t}`, baseFee: 100, durationWeeks: 12, skills: 'HTML, CSS' })
      const other = await createCourse(tx, sup, { departmentId: dept2.id, title: `Other ${t}`, baseFee: 100 })
      await updateCourseDetails(tx, sup, dup.id, { durationValue: 120, durationUnit: 'hours', skills: 'HTML, CSS' })
      const [d2] = await tx.select().from(courses).where(eq(courses.id, dup.id))
      check('editing sets hours and works out the weeks', d2.durationValue === 120 && d2.durationUnit === 'hours' && d2.durationWeeks === 10)
      await throws(tx, 'a duration of 0 is refused', () => updateCourseDetails(tx, sup, dup.id, { durationValue: 0, durationUnit: 'days', skills: '' }))
      await tx.insert(courseTopics).values({ courseId: dup.id, title: 'Topic 1', sortOrder: 1 })

      // a student of the duplicate, with a certificate issued under the duplicate's name
      const reg = await createRegistration(tx, counselor, { person: { firstName: 'Merge', phone: '9866611001' }, departmentId: dept.id, courseId: dup.id, totalFee: 100, enrollmentDate: '2026-01-01' })
      await tx.execute(sql`reset role`)
      const issuedAt = new Date('2026-06-01T06:00:00Z'), certNo = `CERT-M-${t}`
      const hash = certHash(certNo, reg.id, issuedAt)
      await tx.insert(certificates).values({ certNo, branchId: b.id, registrationId: reg.id, issuedAt, verificationHash: hash, courseTitle: dup.title })
      let v = await verifyCertificateIn(tx, hash)
      check('before: the certificate shows the duplicate name and its set duration', v.found && v.course === dup.title && v.durationLabel === '120 hours', v.found ? `${v.course} / ${v.durationLabel}` : '')
      await applyTenant(tx, sup)

      await throws(tx, 'courses of another category do not merge', () => mergeCourses(tx, sup, { keepId: keep.id, mergeIds: [other.id] }), /same category/)
      await throws(tx, 'only head office merges', () => mergeCourses(tx, counselor, { keepId: keep.id, mergeIds: [dup.id] }), /head office/)
      const res = await mergeCourses(tx, sup, { keepId: keep.id, mergeIds: [dup.id] })
      check('merged: the registration moved', res.moved.registrations === 1, JSON.stringify(res.moved))
      const [r] = (await tx.execute<{ course_id: string }>(sql`select course_id from registrations where id = ${reg.id}`)).rows
      check('the student is now on the kept course', r.course_id === keep.id)
      const [k] = await tx.select().from(courses).where(eq(courses.id, keep.id))
      check('the kept course keeps its own duration and takes the skills it lacked', k.durationValue === 3 && k.durationUnit === 'months' && k.skills === 'HTML, CSS')
      check('the kept course took the syllabus it lacked', (await tx.select().from(courseTopics).where(eq(courseTopics.courseId, keep.id))).length === 1)
      const [gone] = await tx.select().from(courses).where(eq(courses.id, dup.id))
      check('the duplicate is switched off and points at the kept course', !gone.isActive && gone.mergedInto === keep.id)
      check('the duplicate leaves the course list', !(await listCourses(tx, sup)).some((c) => c.id === dup.id))
      await throws(tx, 'a merged course cannot be merged again', () => mergeCourses(tx, sup, { keepId: keep.id, mergeIds: [dup.id] }), /already merged/)
      await tx.execute(sql`reset role`)
      v = await verifyCertificateIn(tx, hash)
      check('after: verify shows the kept name and its duration', v.found && v.course === keep.title && v.durationLabel === '3 months', v.found ? `${v.course} / ${v.durationLabel}` : '')
      const [frozen] = await tx.select().from(certificates).where(eq(certificates.verificationHash, hash))
      check('the issued certificate row itself is untouched', frozen.courseTitle === dup.title)
      // corrected by hand (Edit / Correct) to that same old name: it prints as typed, not the kept course's name
      await applyTenant(tx, sup)
      const ed = await certificateForEdit(tx, sup, frozen.id)
      await editCertificate(tx, sup, frozen.id, { ...ed, toolsLabel: 'Tools', courseTitle: 'Certificate Course in Basic Computer' })
      await tx.execute(sql`reset role`)
      v = await verifyCertificateIn(tx, hash)
      check('Edit: a new course name prints on the certificate', v.found && v.course === 'Certificate Course in Basic Computer', v.found ? v.course : '')
      await applyTenant(tx, sup)
      await editCertificate(tx, sup, frozen.id, { ...ed, toolsLabel: 'Tools', courseTitle: dup.title })
      await tx.execute(sql`reset role`)
      v = await verifyCertificateIn(tx, hash)
      check('a name corrected by hand prints as typed, even a merged course’s name', v.found && v.course === dup.title, v.found ? v.course : '')
      throw new Rollback()
    })
  } catch (e) { if (!(e instanceof Rollback)) throw e }
  await pool.end()
  console.log(failed ? `\n${failed} FAILED` : '\nall passed (rolled back)')
  process.exit(failed ? 1 : 0)
}
main()
