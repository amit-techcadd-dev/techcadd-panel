// Head office completes what is missing (course end date, attendance, capstone) and issues, from the certificate desk.
// Against the real DB in ONE rolled-back transaction.
import { eq, sql } from 'drizzle-orm'
import { db, pool } from '../lib/db/client'
import { assessments, branches, departments, lookups, registrations, users } from '../lib/db/schema'
import { applyTenant, type Actor, type Tx } from '../lib/db/withTenant'
import { bulkFixAndIssue, fixAndIssueCertificate } from '../modules/certificates/override'
import { setVerifyPageMode, verifyPageModeIn } from '../modules/certificates/verify-page'
import { adoptUnsignedCertificates } from '../modules/certificates/adopt'
import { certificates } from '../lib/db/schema'
import { getEligibility, verifyCertificateIn } from '../modules/certificates/service'
import { certificateDesk } from '../modules/certificates/documents'
import { createRegistration } from '../modules/registrations/service'
import { todayIST } from '../modules/fees/plan'
import { recordPayment } from '../modules/fees/service'

class Rollback extends Error {}
let failed = 0
const check = (n: string, ok: boolean, x = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x ? ' - ' + x : ''}`); if (!ok) failed++ }
async function throws(tx: Tx, name: string, fn: () => Promise<unknown>, match: RegExp) {
  await tx.execute(sql`savepoint sp`)
  try { await fn(); check(name, false, 'expected error') }
  catch (e) { await tx.execute(sql`rollback to savepoint sp`); check(name, match.test(String(e)), String(e).slice(0, 110)) }
}

async function main() {
  try {
    await db.transaction(async (tx) => {
      const [b] = await tx.insert(branches).values({ code: 'FX1', name: 'Fix A' }).returning()
      const [um] = await tx.insert(users).values({ branchId: b.id, name: 'm', email: 'm@fix.test.invalid', passwordHash: 'x' }).returning()
      const [us] = await tx.insert(users).values({ branchId: null, name: 's', email: 's@fix.test.invalid', passwordHash: 'x' }).returning()
      const mgr: Actor = { userId: um.id, role: 'branch_manager', branchId: b.id }
      const head: Actor = { userId: us.id, role: 'super_admin', branchId: null }
      const [dept] = await tx.select().from(departments).limit(1)
      await applyTenant(tx, mgr)
      const reg = await createRegistration(tx, mgr, { person: { firstName: 'Fix', lastName: 'Me', phone: '9866611001' }, departmentId: dept.id, totalFee: 500000, enrollmentDate: '2026-10-01' })
      const [cash] = await tx.select().from(lookups).where(eq(lookups.value, 'Cash'))
      await recordPayment(tx, mgr, { registrationId: reg.id, amount: 500000, modeId: cash.id })
      const today = todayIST()

      const row = async () => (await certificateDesk(tx, head, { list: 'requests', q: 'Fix Me', today, branchId: null })).rows[0]
      await applyTenant(tx, head)
      const before = await row()
      check('desk: end date, attendance and capstone block it', ['Course end date not set', 'Attendance: no classes recorded', 'Capstone project not approved by the trainer'].every((x) => before.blockers.includes(x)), before.blockers.join(' | '))

      await applyTenant(tx, mgr)
      await throws(tx, 'only head office completes them', () => fixAndIssueCertificate(tx, mgr, reg.id, { endDate: today, issue: true }), /Only head office/)
      await applyTenant(tx, head)
      await throws(tx, 'end date in the future refused', () => fixAndIssueCertificate(tx, head, reg.id, { endDate: '2099-01-01' }), /today or earlier/)
      await throws(tx, 'attended more than held refused', () => fixAndIssueCertificate(tx, head, reg.id, { attendance: { classes: 5, present: 6 } }), /no more than held/)

      const part = await fixAndIssueCertificate(tx, head, reg.id, { endDate: today, issue: true })
      check('only the end date: saved, not issued, the rest still listed', !part.certNo && part.reasons.some((r) => r.startsWith('Attendance')) && part.reasons.some((r) => r.startsWith('Capstone')), part.reasons.join(' | '))
      const [r1] = await tx.select({ end: registrations.expectedEndDate }).from(registrations).where(eq(registrations.id, reg.id))
      check('end date saved', r1.end === today, String(r1.end))

      await throws(tx, 'issue date in the future refused', () => fixAndIssueCertificate(tx, head, reg.id, { attendance: { classes: 30, present: 28 }, capstone: { title: 'X project', tools: '' }, issueDate: '2099-01-01', issue: true }), /Issue date: today or earlier/)
      await tx.update(registrations).set({ expectedEndDate: '2026-10-20' }).where(eq(registrations.id, reg.id))
      const done = await fixAndIssueCertificate(tx, head, reg.id, { attendance: { classes: 30, present: 28 }, capstone: { title: 'Library system', tools: 'React, Node.js' }, courseTitle: 'Advanced Web Development', issueDate: 'end', issue: true })
      const [ce] = (await tx.execute<{ course_title: string; day: string }>(sql`select course_title, (issued_at at time zone 'Asia/Kolkata')::date::text as day from certificates where registration_id = ${reg.id}`)).rows
      const [hc] = (await tx.execute<{ h: string }>(sql`select verification_hash as h from certificates where registration_id = ${reg.id}`)).rows
      check('a certificate issued on an earlier date still verifies', (await verifyCertificateIn(tx, hc.h)).found)
      check('the course name asked for is printed, issued on the course end date', ce?.course_title === 'Advanced Web Development' && ce.day === '2026-10-20', JSON.stringify(ce))
      check('attendance and project set: the certificate is issued', !!done.certNo && !!done.requestId, JSON.stringify(done))
      const el = await getEligibility(tx, reg.id)
      check('attendance 93% from 28 of 30', el.attendancePct === 93 && el.sessionsTotal === 30, `${el.attendancePct}% of ${el.sessionsTotal}`)
      const [cap] = await tx.select().from(assessments).where(eq(assessments.registrationId, reg.id))
      check('capstone recorded as approved by head office, with its tools', cap?.kind === 'capstone' && cap.approvedBy === us.id && cap.tools === 'React, Node.js')
      const after = await row()
      check('desk shows it issued', after.stage === 'issued' && after.certNo === done.certNo, after.stage)
      await throws(tx, 'not issued twice', () => fixAndIssueCertificate(tx, head, reg.id, { issue: true }), /already been issued/)
      // bulk: two students, one with fees due
      await applyTenant(tx, mgr)
      const mk = async (first: string, phone: string, pay: boolean) => {
        const x = await createRegistration(tx, mgr, { person: { firstName: first, lastName: 'Bulk', phone }, departmentId: dept.id, totalFee: 300000, enrollmentDate: '2026-09-01' })
        if (pay) await recordPayment(tx, mgr, { registrationId: x.id, amount: 300000, modeId: cash.id })
        return x
      }
      const ok1 = await mk('Paid', '9866611002', true), due1 = await mk('Due', '9866611003', false)
      await applyTenant(tx, head)
      await throws(tx, 'bulk: only head office', () => bulkFixAndIssue(tx, mgr, [ok1.id], { attendance: { classes: 30, present: 30 }, projectTitle: '{course} project', issueDate: 'today' }), /Only head office/)
      const bk = await bulkFixAndIssue(tx, head, [ok1.id, due1.id], { attendance: { classes: 30, present: 30 }, projectTitle: '{course} project', issueDate: 'today' })
      check('bulk: the paid student issued, the one with fees due not (with why)', bk.issued.length === 1 && bk.issued[0].registrationId === ok1.id && bk.notIssued.length === 1 && bk.notIssued[0].reasons.some((r) => /Fees/.test(r)), JSON.stringify(bk))
      const [dueReg] = await tx.select({ end: registrations.expectedEndDate, ps: registrations.priorSessions }).from(registrations).where(eq(registrations.id, due1.id))
      const dueCaps = await tx.select().from(assessments).where(eq(assessments.registrationId, due1.id))
      check('bulk: the student not issued is left exactly as they were', dueReg.end === null && dueReg.ps === 0 && dueCaps.length === 0, JSON.stringify(dueReg))
      const [cp] = await tx.select({ title: assessments.title }).from(assessments).where(eq(assessments.registrationId, ok1.id))
      check('bulk: the project is named after the course', !!cp && cp.title.endsWith(' project') && !cp.title.includes('{course}'), cp?.title)

      // what a scanned QR shows
      check('scan page: issued only by default', (await verifyPageModeIn(tx)) === 'simple')
      await throws(tx, 'scan page: only head office changes it', () => setVerifyPageMode(tx, mgr, 'full'), /Only head office/)
      await setVerifyPageMode(tx, head, 'full')
      check('scan page: head office switches it to view / download', (await verifyPageModeIn(tx)) === 'full')
      // a certificate put straight into the database (an import): its student's link works at once, never "Not found"
      const imp = await mk('Imported', '9866611004', true)
      const link = 'a'.repeat(63) + '1'
      await tx.execute(sql`reset role`)
      await tx.insert(certificates).values({ certNo: '2021409251', branchId: b.id, registrationId: imp.id, verificationHash: link })
      await applyTenant(tx, head)
      check('an imported certificate verifies straight away', (await verifyCertificateIn(tx, link)).found)
      await throws(tx, 'only head office adopts', () => adoptUnsignedCertificates(tx, mgr), /Only head office/)
      const dry = await adoptUnsignedCertificates(tx, head, { dryRun: true })
      check('the adopt count still lists it, nothing changed', dry.unsigned === 1 && dry.adopted === 0, JSON.stringify(dry))
      const ad = await adoptUnsignedCertificates(tx, head)
      check('adopted: its existing link now verifies', ad.adopted === 1 && (await verifyCertificateIn(tx, link)).found, JSON.stringify(ad))
      check('certificates made here are left alone', (await adoptUnsignedCertificates(tx, head, { dryRun: true })).unsigned === 0)
      await tx.execute(sql`reset role`)
      await tx.execute(sql`alter table certificates disable trigger user`)
      await tx.execute(sql`update certificates set cert_no = '2021409252' where verification_hash = ${link}`)
      await tx.execute(sql`alter table certificates enable trigger user`)
      await applyTenant(tx, head)
      const changed = await verifyCertificateIn(tx, link)
      check('a number changed by hand still answers, with the new number', changed.found && changed.certNo === '2021409252')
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
