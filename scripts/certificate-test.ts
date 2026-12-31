// Whole journey against the real DB in ONE rolled-back transaction:
// enquiry -> registration -> fees -> batch -> attendance -> capstone -> certificate -> public verify.
import { eq, sql } from 'drizzle-orm'
import { db, pool } from '../lib/db/client'
import { branches, certificateRequests, courses, courseTopics, departments, lookups, users } from '../lib/db/schema'
import { applyTenant, type Actor, type Tx } from '../lib/db/withTenant'
import { addAssessment, addBatchMember, approveCapstone, batchRoster, createBatch, createSession, markAttendance } from '../modules/academics/service'
import { approveCertificate, certificateOverview, clearCertificateFees, getEligibility, rejectCertificate, requestCertificate, revokeCertificate, verifyCertificateIn } from '../modules/certificates/service'
import { certificateDesk } from '../modules/certificates/documents'
import { markPrinted, printQueue, recordPrint, waitingIds, waitingToPrint } from '../modules/certificates/printing'
import { lockCertificate, requestPrinting } from '../modules/certificates/edit'
import { createEnquiry } from '../modules/enquiries/service'
import { recordPayment } from '../modules/fees/service'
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
  try {
    await db.transaction(async (tx) => {
      const [a] = await tx.insert(branches).values({ code: 'CA1', name: 'Cert A' }).returning()
      const mk = async (name: string) => (await tx.insert(users).values({ branchId: a.id, name, email: `${name}@cert.test.invalid`, passwordHash: 'x' }).returning())[0]
      const [uc, ut, um, uacc, ut2, upr] = [await mk('c'), await mk('t'), await mk('m'), await mk('acc'), await mk('t2'), await mk('pr')]
      const [dept] = await tx.select().from(departments).limit(1)
      const [cash] = await tx.select().from(lookups).where(eq(lookups.value, 'Cash'))
      const counselor: Actor = { userId: uc.id, role: 'counselor', branchId: a.id }
      const trainer: Actor = { userId: ut.id, role: 'trainer', branchId: a.id }
      const otherTrainer: Actor = { userId: ut2.id, role: 'trainer', branchId: a.id }
      const mgr: Actor = { userId: um.id, role: 'branch_manager', branchId: a.id }
      const acct: Actor = { userId: uacc.id, role: 'accountant', branchId: a.id }
      const printer: Actor = { userId: upr.id, role: 'printing', branchId: a.id }
      await applyTenant(tx, mgr)

      const enq = await createEnquiry(tx, counselor, { person: { firstName: 'Asha', lastName: 'Gill', phone: '9866600001' }, departmentId: dept.id, proposedFee: 1000000 })
      const reg = await createRegistration(tx, counselor, { enquiryId: enq.enquiry.id, enrollmentDate: '2026-10-01' })
      await tx.execute(sql`reset role`)
      await tx.execute(sql`insert into user_roles (user_id, role) values (${ut.id}, 'trainer') on conflict do nothing`)
      await applyTenant(tx, mgr)
      const batch = await createBatch(tx, mgr, { name: 'CSE Morning', departmentId: dept.id, trainerId: ut.id, capacity: 1 })
      await addBatchMember(tx, mgr, batch.id, reg.id)
      await throws(tx, 'batch capacity enforced', async () => {
        const r2 = await createRegistration(tx, counselor, { person: { firstName: 'Extra', phone: '9866600002' }, departmentId: dept.id, totalFee: 100, enrollmentDate: '2026-10-01' })
        await addBatchMember(tx, mgr, batch.id, r2.id)
      }, /full/)

      let el = await getEligibility(tx, reg.id)
      check('starts NOT eligible with three exact blockers', !el.eligible && el.reasons.length === 3, el.reasons.join(' | '))
      check('fee blocker shows the amount', el.reasons.some((r) => /Fees: ₹10,000 pending/.test(r)))

      // asked for only when everything is done
      await throws(tx, 'cannot be requested while fees are due (or anything else is missing)', () => requestCertificate(tx, counselor, reg.id), /Not ready for the certificate yet: Fees: ₹10,000 pending/)
      // a request from before the rule (or made by hand) is still checked again by accounts and on issue
      const oldRequest = async () => (await tx.insert(certificateRequests).values({ branchId: a.id, registrationId: reg.id, requestedBy: uc.id, blockingReasons: [] }).returning())[0]
      await throws(tx, 'accounts cannot clear fees while money is due', async () => clearCertificateFees(tx, acct, (await oldRequest()).id), /still due/)
      // the branch manager needs no accounts step, but still cannot issue while fees are due
      await throws(tx, 'the branch manager skips accounts, but not unpaid fees', async () => approveCertificate(tx, mgr, (await oldRequest()).id), /Fees: ₹10,000 pending/)

      // fees
      await recordPayment(tx, counselor, { registrationId: reg.id, amount: 1000000, modeId: cash.id })
      // attendance: 10 sessions, present 7 -> 70% (blocks), then 9/10... use 5 more present
      const days = Array.from({ length: 10 }, (_, i) => `2026-10-${String(i + 2).padStart(2, '0')}`)
      const sessions: Awaited<ReturnType<typeof createSession>>[] = []
      for (const d of days) sessions.push(await createSession(tx, trainer, { batchId: batch.id, sessionDate: d }))
      await throws(tx, 'another trainer cannot mark attendance for this batch', () => markAttendance(tx, otherTrainer, sessions[0].id, [{ registrationId: reg.id, present: true }]), /not your batch/)
      for (let i = 0; i < 10; i++) await markAttendance(tx, trainer, sessions[i].id, [{ registrationId: reg.id, present: i < 7 }])
      el = await getEligibility(tx, reg.id)
      check('attendance 70% shown exactly like the spec', el.reasons.includes('Attendance: 70% (need 80%)'), el.reasons.join(' | '))
      check('fees now clear', el.feeBalance === 0 && !el.reasons.some((r) => r.startsWith('Fees')))

      // fix attendance: flip 2 absences to present -> 90%
      // changing an earlier day's attendance needs "Change attendance": not the trainer, the academic manager
      await throws(tx, 'a trainer cannot change attendance of an earlier day', () => markAttendance(tx, trainer, sessions[7].id, [{ registrationId: reg.id, present: true }]), /Change attendance/)
      const academic: Actor = { ...trainer, role: 'academic_manager' }
      await markAttendance(tx, academic, sessions[7].id, [{ registrationId: reg.id, present: true }])
      await markAttendance(tx, academic, sessions[8].id, [{ registrationId: reg.id, present: true }])
      el = await getEligibility(tx, reg.id)
      check('90% attendance passes; only capstone blocks', el.attendancePct === 90 && el.reasons.length === 1 && /Capstone/.test(el.reasons[0]), el.reasons.join(' | '))

      await addAssessment(tx, trainer, { registrationId: reg.id, kind: 'test', title: 'Unit 1', score: 40, maxScore: 50 })
      await addAssessment(tx, trainer, { registrationId: reg.id, kind: 'assignment', title: 'HW 1', score: 6, maxScore: 10 })
      const rosterNow = await batchRoster(tx, trainer, batch.id)
      check('roster shows the average of graded work (80% and 60% -> 70%)', rosterNow.rows[0].avgScore === 70 && rosterNow.rows[0].graded === 2, String(rosterNow.rows[0].avgScore))
      await throws(tx, 'score above the maximum is rejected', () => addAssessment(tx, trainer, { registrationId: reg.id, kind: 'test', title: 'Bad', score: 11, maxScore: 10 }), /between 0 and/)
      await throws(tx, 'a test needs marks', () => addAssessment(tx, trainer, { registrationId: reg.id, kind: 'test', title: 'No marks' }), /required/)
      await throws(tx, 'other trainer cannot grade my student', () => addAssessment(tx, otherTrainer, { registrationId: reg.id, kind: 'test', title: 'x', score: 1, maxScore: 2 }), /not in your batch/)
      await throws(tx, 'counselor cannot grade', () => addAssessment(tx, counselor, { registrationId: reg.id, kind: 'test', title: 'x', score: 1, maxScore: 2 }), /Forbidden/)
      const cap = await addAssessment(tx, trainer, { registrationId: reg.id, kind: 'capstone', title: 'Final project' })
      await throws(tx, 'counselor cannot approve a capstone', () => approveCapstone(tx, counselor, cap.id), /Forbidden/)
      await approveCapstone(tx, trainer, cap.id)
      el = await getEligibility(tx, reg.id)
      check('all three gates clear -> eligible', el.eligible && el.reasons.length === 0)

      // request/approve
      const overview = await certificateOverview(tx, mgr)
      check('overview lists the student as eligible', overview.find((o) => o.registrationId === reg.id)?.eligibility.eligible === true)
      const pending = (await requestCertificate(tx, counselor, reg.id)).request
      check('request made when eligible has no blockers recorded', (pending.blockingReasons as string[]).length === 0)
      // the Issue Certificate page lists it as pending until accounts approves, then as ready
      const onIssue = async (stage: string) => (await certificateDesk(tx, mgr, { list: 'issue', stage, today: '2027-01-01', branchId: a.id })).rows.some((x) => x.registrationId === reg.id)
      check('issue desk: waiting for accounts shows as pending, not ready', (await onIssue('pending')) && !(await onIssue('ready')))
      await throws(tx, 'a trainer cannot issue certificates', () => approveCertificate(tx, trainer, pending.id), /Forbidden/)
      await throws(tx, 'a counselor cannot clear fees (that is accounts)', () => clearCertificateFees(tx, counselor, pending.id), /Forbidden/)
      await throws(tx, 'a counselor cannot issue certificates', () => approveCertificate(tx, counselor, pending.id), /Forbidden/)
      await throws(tx, 'accounts cannot issue before the fees are cleared', () => approveCertificate(tx, acct, pending.id), /not cleared the fees/)
      await clearCertificateFees(tx, acct, pending.id)
      check('issue desk: approved but the course not known to be over stays pending', (await onIssue('pending')) && !(await onIssue('ready')))
      await tx.execute(sql`update registrations set expected_end_date = '2026-10-02' where id = ${reg.id}`)
      check('issue desk: approved with the course over moves from pending to ready', (await onIssue('ready')) && !(await onIssue('pending')))
      await throws(tx, 'fees cannot be cleared twice', () => clearCertificateFees(tx, acct, pending.id), /already cleared/)
      check('overview shows the clearance', (await certificateOverview(tx, mgr)).find((o) => o.registrationId === reg.id)?.feeCleared === true)
      const cert = await approveCertificate(tx, acct, pending.id) // accounts cleared the fees -> accounts issues the certificate
      check('certificate number format + 64-char hash', /^CERT-CA1-\d{4}-0001$/.test(cert.certNo) && cert.verificationHash.length === 64, cert.certNo)
      await throws(tx, 'cannot request again after issue', () => requestCertificate(tx, counselor, reg.id), /already been issued/)

      const v = await verifyCertificateIn(tx, cert.verificationHash)
      check('public verification returns holder and course', v.found && v.name === 'Asha Gill' && !v.revoked)
      const bad = await verifyCertificateIn(tx, cert.verificationHash.slice(0, 63) + (cert.verificationHash.endsWith('0') ? '1' : '0'))
      check('a one-character-off hash is NOT found', !bad.found)
      await throws(tx, 'tampering with the stored hash is rejected by the DB', () => tx.execute(sql`update certificates set verification_hash = repeat('a', 64)`), /immutable|permission denied/)
      await throws(tx, 'certificates cannot be deleted', () => tx.execute(sql`delete from certificates`), /permission denied|cannot be deleted/)

      // printing: an issued certificate reaches the Printing role's queue only once someone asks for it ("Request printing",
      // which locks it too); locking alone does not send it
      await tx.execute(sql`reset role`); await applyTenant(tx, printer)
      const queued = async (status = '') => (await printQueue(tx, printer, { status, branchId: a.id })).rows.find((x) => x.certificateId === cert.id)
      check('not asked to print yet: not in the print queue', !(await queued()))
      await throws(tx, '…and it cannot be downloaded to print', () => recordPrint(tx, printer, cert.id, 'course'), /not asked for/)
      await tx.execute(sql`reset role`); await applyTenant(tx, acct)
      await lockCertificate(tx, acct, cert.id)
      await tx.execute(sql`reset role`); await applyTenant(tx, printer)
      check('locked but not asked to print: still not in the queue', !(await queued()) && (await waitingToPrint(tx)) === 0)
      await throws(tx, 'a trainer cannot request printing', () => requestPrinting(tx, trainer, cert.id), /Forbidden/)
      await tx.execute(sql`reset role`); await applyTenant(tx, counselor)
      await requestPrinting(tx, counselor, cert.id)
      await requestPrinting(tx, counselor, cert.id) // asking again does nothing
      await tx.execute(sql`reset role`); await applyTenant(tx, printer)
      check('the counsellor asked: it is in the queue, with who asked', (await queued('waiting'))?.requestedBy === 'c')
      check('an issued certificate shows up in the print queue, to print', (await queued('waiting'))?.printed === false && (await waitingToPrint(tx)) >= 1)
      await throws(tx, 'a trainer cannot open the print queue', () => printQueue(tx, trainer, { branchId: a.id }), /Forbidden/)
      await throws(tx, 'a trainer cannot mark a certificate printed', () => recordPrint(tx, trainer, cert.id, 'course'), /Forbidden/)
      await throws(tx, 'no project certificate to print when the course has none', () => recordPrint(tx, printer, cert.id, 'project'), /no project certificate/)
      // marking printed without downloading (bulk "Mark as printed" / "Mark all"): its own tick, the same queue
      check('"Mark all" finds the waiting certificate, and the search narrows it', (await waitingIds(tx, printer, { branchId: a.id })).includes(cert.id) && !(await waitingIds(tx, printer, { q: 'no-such-person-xyz', branchId: a.id })).includes(cert.id))
      await throws(tx, 'a trainer cannot mark printed without downloading', () => markPrinted(tx, trainer, cert.id), /Forbidden/)
      await throws(tx, 'downloading to print alone does not allow marking printed by hand', () => markPrinted(tx, { ...printer, perms: ['printing:read', 'printing:update'] }, cert.id), /Forbidden: complete printing/)
      await tx.execute(sql`savepoint mp`)
      const marked = await markPrinted(tx, printer, cert.id)
      const mk1 = await queued('printed')
      check('marking printed records the course print, with who', marked.join() === 'course' && !!mk1?.printed && mk1.coursePrint?.by === 'pr' && mk1.coursePrint.times === 1)
      check('a marked certificate leaves "Mark all"', !(await waitingIds(tx, printer, { branchId: a.id })).includes(cert.id))
      check('marking again does nothing (already printed)', (await markPrinted(tx, printer, cert.id)).length === 0 && (await queued())?.coursePrint?.times === 1)
      await tx.execute(sql`rollback to savepoint mp`)
      await recordPrint(tx, printer, cert.id, 'course')
      const done = await queued('printed')
      check('downloading marks it printed, with when and by whom', !!done?.printed && done.coursePrint?.by === 'pr' && done.coursePrint.times === 1, JSON.stringify(done?.coursePrint))
      check('a printed certificate leaves the "to print" list', !(await queued('waiting')))
      await recordPrint(tx, printer, cert.id, 'course')
      check('a reprint is counted', (await queued())?.coursePrint?.times === 2)
      await throws(tx, 'the print log cannot be changed', () => tx.execute(sql`delete from certificate_prints`), /permission denied/)
      await tx.execute(sql`reset role`); await applyTenant(tx, trainer)
      await throws(tx, 'the database refuses a print record from someone without printing', () => tx.execute(sql`insert into certificate_prints (certificate_id, branch_id, printed_by) values (${cert.id}, ${a.id}, ${ut.id})`), /row-level security|permission denied/)
      await tx.execute(sql`reset role`); await applyTenant(tx, mgr)
      check('the issue desk shows it printed', !!(await certificateDesk(tx, mgr, { list: 'issue', today: '2027-01-01', branchId: a.id })).rows.find((x) => x.certificateId === cert.id)?.printedAt)

      // revoking: head office only (the app, and the database too)
      await throws(tx, 'a branch manager cannot revoke', () => revokeCertificate(tx, mgr, cert.id, 'issued in error'), /Only head office/)
      await throws(tx, 'the database refuses a revoke that is not head office', () => tx.execute(sql`update certificates set is_revoked = true where id = ${cert.id}`), /only head office/)
      const head: Actor = { userId: um.id, role: 'super_admin', branchId: null }
      await tx.execute(sql`reset role`); await applyTenant(tx, head)
      await throws(tx, 'a reason is needed', () => revokeCertificate(tx, head, cert.id, ' '), /reason/)
      const rv = await revokeCertificate(tx, head, cert.id, 'issued in error')
      check('revoked by head office, with who and when', rv.isRevoked && rv.revokedBy === um.id && !!rv.revokedAt)
      await throws(tx, 'cannot revoke twice', () => revokeCertificate(tx, head, cert.id, 'again'), /already revoked/)
      await tx.execute(sql`reset role`); await applyTenant(tx, mgr)
      const v2 = await verifyCertificateIn(tx, cert.verificationHash)
      check('revoked certificate still verifies but is flagged REVOKED', v2.found && v2.revoked && v2.revokedReason === 'issued in error')
      await throws(tx, 'a revoked certificate cannot be un-revoked', () => tx.execute(sql`update certificates set is_revoked = false`), /un-revoked|permission denied/)
      const deskRow = async () => (await certificateDesk(tx, mgr, { list: 'requests', today: '2027-01-01', branchId: a.id })).rows.find((x) => x.registrationId === reg.id)
      check('the desk shows it revoked, with the reason', (await deskRow())?.stage === 'revoked' && (await deskRow())?.revoked?.reason === 'issued in error')
      check('a revoked certificate leaves the print queue', !(await printQueue(tx, mgr, { branchId: a.id })).rows.some((x) => x.certificateId === cert.id))
      await throws(tx, 'a revoked certificate cannot be printed', () => recordPrint(tx, mgr, cert.id, 'course'), /revoked/)

      // the student no longer sees it
      const student: Actor = { userId: uc.id, role: 'student', branchId: a.id, personId: reg.personId }
      await tx.execute(sql`reset role`); await applyTenant(tx, student)
      const [seen] = (await tx.execute<{ n: number }>(sql`select count(*)::int as n from certificates where registration_id = ${reg.id}`)).rows
      check('the student cannot see the revoked certificate', seen.n === 0)
      check('... nor in their portal overview', !(await certificateOverview(tx, student)).find((o) => o.registrationId === reg.id)?.certificateId)
      await tx.execute(sql`reset role`); await applyTenant(tx, mgr)

      // issued again: a new request, a new number; the old one stays revoked
      const again = (await requestCertificate(tx, counselor, reg.id)).request
      check('after revoking, the certificate can be requested again', !!again.id)
      check('the desk follows the new request', ['waiting', 'approved'].includes((await deskRow())?.stage ?? ''), (await deskRow())?.stage)
      const cert2 = await approveCertificate(tx, mgr, again.id)
      check('issued again with a new number', cert2.certNo !== cert.certNo && /-0002$/.test(cert2.certNo), cert2.certNo)
      check('the desk shows the new certificate as issued', (await deskRow())?.certNo === cert2.certNo && (await deskRow())?.stage === 'issued')
      check('the old number still verifies as REVOKED', (await verifyCertificateIn(tx, cert.verificationHash) as { revoked?: boolean }).revoked === true)
      await throws(tx, 'only one live certificate per student', () => requestCertificate(tx, counselor, reg.id), /already been issued/)
      await tx.execute(sql`reset role`); await applyTenant(tx, student)
      check('the student sees the new certificate', (await certificateOverview(tx, student)).find((o) => o.registrationId === reg.id)?.certNo === cert2.certNo)
      await tx.execute(sql`reset role`); await applyTenant(tx, mgr)

      // two more gates: the course's time must be over, and its syllabus complete (ticked by trainer and student)
      await tx.execute(sql`reset role`)
      const [crs] = await tx.insert(courses).values({ departmentId: dept.id, title: `Cert rules ${Date.now()}`, durationWeeks: 4 }).returning()
      await tx.insert(courseTopics).values([{ courseId: crs.id, title: 'Topic 1', sortOrder: 1 }, { courseId: crs.id, title: 'Topic 2', sortOrder: 2 }])
      await applyTenant(tx, mgr)
      const r4 = await createRegistration(tx, counselor, { person: { firstName: 'Rule', phone: '9866600004' }, departmentId: dept.id, courseId: crs.id, totalFee: 100, enrollmentDate: '2026-10-01', expectedEndDate: '2099-01-01' })
      el = await getEligibility(tx, r4.id)
      check('the course must be over', el.reasons.some((r) => /^Course duration: not over yet \(ends 1 Jan 2099\)$/.test(r)), el.reasons.join(' | '))
      check('the syllabus must be complete', el.reasons.some((r) => /^Syllabus: 0 of 2 topics done/.test(r)), el.reasons.join(' | '))
      await throws(tx, 'a student not ready cannot be requested', () => requestCertificate(tx, counselor, r4.id), /Not ready for the certificate yet: .*Course duration.*Syllabus/)

      // rejection path on a second student (a request from before the rule)
      const r3 = await createRegistration(tx, counselor, { person: { firstName: 'Nope', phone: '9866600003' }, departmentId: dept.id, totalFee: 5000, enrollmentDate: '2026-10-01' })
      const [request] = await tx.insert(certificateRequests).values({ branchId: a.id, registrationId: r3.id, requestedBy: uc.id, blockingReasons: [] }).returning()
      await rejectCertificate(tx, mgr, request.id, 'fees pending')
      const [rq] = (await tx.execute<{ status: string }>(sql`select status from certificate_requests where id = ${request.id}`)).rows
      check('manager can reject with a reason', rq.status === 'rejected')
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
