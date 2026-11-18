// Enquiry desk against the real DB, inside ONE transaction that is rolled back.
import { eq, sql } from 'drizzle-orm'
import { db, pool } from '../lib/db/client'
import { branches, calls, departments, enquiries, lookups, users } from '../lib/db/schema'
import { applyTenant, type Actor, type Tx } from '../lib/db/withTenant'
import { createEnquiry, enquiryHistory, listEnquiries, logCall, promoteCall, transitionEnquiry, updateCall, updateLead } from '../modules/enquiries/service'

class Rollback extends Error {}
let failed = 0
const check = (n: string, ok: boolean, x = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x ? ' - ' + x : ''}`); if (!ok) failed++ }
async function throws(tx: Tx, name: string, fn: () => Promise<unknown>, match?: RegExp) {
  await tx.execute(sql`savepoint sp`)
  try { await fn(); check(name, false, 'expected error') }
  catch (e) {
    await tx.execute(sql`rollback to savepoint sp`)
    check(name, !match || match.test(String(e)), match ? String(e).slice(0, 80) : '')
  }
}

async function main() {
  try {
    await db.transaction(async (tx) => {
      const [a] = await tx.insert(branches).values({ code: 'EA1', name: 'Enq A' }).returning()
      const [b] = await tx.insert(branches).values({ code: 'EB1', name: 'Enq B' }).returning()
      const [ua] = await tx.insert(users).values({ branchId: a.id, name: 'Counselor A', email: 'ca@test.invalid', passwordHash: 'x' }).returning()
      const [ub] = await tx.insert(users).values({ branchId: b.id, name: 'Counselor B', email: 'cb@test.invalid', passwordHash: 'x' }).returning()
      const [dept] = await tx.select().from(departments).limit(1)
      const [reason] = await tx.select().from(lookups).where(eq(lookups.kind, 'not_joined_reason')).limit(1)
      const actA: Actor = { userId: ua.id, role: 'counselor', branchId: a.id }
      const actB: Actor = { userId: ub.id, role: 'counselor', branchId: b.id }

      await applyTenant(tx, actA)
      const r1 = await createEnquiry(tx, actA, { person: { firstName: 'Riya', phone: '+91 98765-43210' }, departmentId: dept.id, proposedFee: 1500000 })
      check('enquiry number minted in branch format', /^ENQ-EA1-\d{2}-0001$/.test(r1.enquiry.enquiryNo), r1.enquiry.enquiryNo)
      check('new enquiry starts as "new"', r1.enquiry.status === 'new')

      const r2 = await createEnquiry(tx, actA, { person: { firstName: 'Riya Sharma', phone: '9876543210' }, departmentId: dept.id })
      check('same phone (different format) reuses the SAME person', r2.personWasExisting && r2.person.id === r1.person.id)
      check('second enquiry gets the next number', r2.enquiry.enquiryNo.endsWith('-0002'))

      await throws(tx, 'invalid phone rejected', () => createEnquiry(tx, actA, { person: { firstName: 'X', phone: '123' } }), /10-digit/)
      await throws(tx, 'follow_up without a date rejected', () => transitionEnquiry(tx, actA, { enquiryId: r1.enquiry.id, to: 'follow_up' }), /needs a date/)
      await throws(tx, 'not_joined without a reason rejected', () => transitionEnquiry(tx, actA, { enquiryId: r1.enquiry.id, to: 'not_joined' }), /reason/)

      await transitionEnquiry(tx, actA, { enquiryId: r1.enquiry.id, to: 'follow_up', followUpDate: '2026-10-05', note: 'call back' })
      await transitionEnquiry(tx, actA, { enquiryId: r1.enquiry.id, to: 'not_joined', notJoinedReasonId: reason.id })
      await throws(tx, 'joined only by registering', () => transitionEnquiry(tx, actA, { enquiryId: r1.enquiry.id, to: 'joined' }), /register them/)
      const j = await transitionEnquiry(tx, actA, { enquiryId: r1.enquiry.id, to: 'joined' }, { byRegistration: true })
      check('can reach joined', j.status === 'joined')
      await throws(tx, 'joined is final', () => transitionEnquiry(tx, actA, { enquiryId: r1.enquiry.id, to: 'dead' }), /Illegal/)

      const hist = await enquiryHistory(tx, actA, r1.enquiry.id)
      check('every change is in history', hist.length === 4 && hist.map((h) => h.toStatus).join() === 'new,follow_up,not_joined,joined', hist.map((h) => h.toStatus).join())

      const call = await logCall(tx, actA, { person: { firstName: 'Random', phone: '9000000001' }, remarks: 'asked fees' })
      check('random call logged against a person', !!call.call.personId)

      // a group of students: kept on the call, left alone when an edit does not send it, carried to the enquiry
      const grp = await logCall(tx, actA, { person: { firstName: 'Group', phone: '9000000009' }, groupSize: 6 })
      check('call keeps the group size', grp.call.groupSize === 6)
      await throws(tx, 'a group of one is rejected', () => logCall(tx, actA, { person: { firstName: 'G1', phone: '9000000008' }, groupSize: 1 }), /at least 2/)
      await updateCall(tx, actA, { id: grp.call.id, remarks: 'edited' })
      check('an edit without the size keeps it', (await tx.select().from(calls).where(eq(calls.id, grp.call.id)))[0].groupSize === 6)
      const grpEnq = await promoteCall(tx, actA, grp.call.id, { departmentId: dept.id })
      check('the enquiry made from the call is the same group', grpEnq.groupSize === 6)
      const grpLead = await createEnquiry(tx, actA, { person: { firstName: 'Lead Group', phone: '9000000007' }, lead: { visited: false, callDone: false, groupSize: 12 } })
      check('a lead keeps the group size', grpLead.enquiry.groupSize === 12)
      await updateLead(tx, actA, { enquiryId: grpLead.enquiry.id, lead: { visited: false, callDone: false, groupSize: null } })
      check('turning the toggle off clears it', (await tx.select().from(enquiries).where(eq(enquiries.id, grpLead.enquiry.id)))[0].groupSize === null)

      // back-dating: a call that came on an earlier day, entered today; corrected later; then the visit, also back-dated
      const d13 = new Date(Date.now() - 3 * 86400_000), d14 = new Date(Date.now() - 2 * 86400_000), d15 = new Date(Date.now() - 86400_000)
      const old = await logCall(tx, actA, { person: { firstName: 'Late', phone: '9000000002' }, calledAt: d14.toISOString() })
      check('a random call can be logged with an earlier call date', old.call.calledAt.getTime() === d14.getTime())
      await throws(tx, 'a call date in the future is refused', () => logCall(tx, actA, { person: { firstName: 'Soon', phone: '9000000003' }, calledAt: new Date(Date.now() + 86400_000).toISOString() }), /future/)
      await updateCall(tx, actA, { id: old.call.id, calledAt: d13.toISOString() })
      const [moved] = await tx.select().from(calls).where(eq(calls.id, old.call.id))
      check('editing a call changes its call date', moved.calledAt.getTime() === d13.getTime())
      await updateCall(tx, actA, { id: old.call.id, remarks: 'no date sent' })
      check('editing without a date keeps it', (await tx.select().from(calls).where(eq(calls.id, old.call.id)))[0].calledAt.getTime() === d13.getTime())
      const visit = await promoteCall(tx, actA, old.call.id, { departmentId: dept.id, visitedAt: d15.toISOString() })
      check('marking visited with an earlier date dates the visit and the enquiry by it', visit.visitedAt?.getTime() === d15.getTime() && visit.createdAt.getTime() === d15.getTime())
      const late = await logCall(tx, actA, { person: { firstName: 'Later', phone: '9000000004' }, calledAt: d14.toISOString() })
      await throws(tx, 'a visit before the call is refused', () => promoteCall(tx, actA, late.call.id, { departmentId: dept.id, visitedAt: d13.toISOString() }), /before the call/)
      // an enquiry / lead: added with the day it came, then both dates corrected
      const walk = await createEnquiry(tx, actA, { person: { firstName: 'Walk', phone: '9000000005' }, departmentId: dept.id, lead: { visited: true, callDone: false, addedAt: d14.toISOString() } })
      check('a visited enquiry added with an earlier date visited that day', walk.enquiry.createdAt.getTime() === d14.getTime() && walk.enquiry.visitedAt?.getTime() === d14.getTime())
      await updateLead(tx, actA, { enquiryId: walk.enquiry.id, lead: { visited: true, addedAt: d13.toISOString(), visitedAt: d15.toISOString() } })
      const [fixed] = await tx.select().from(enquiries).where(eq(enquiries.id, walk.enquiry.id))
      check('editing an enquiry changes its enquiry date and visit date', fixed.createdAt.getTime() === d13.getTime() && fixed.visitedAt?.getTime() === d15.getTime())

      const list = await listEnquiries(tx, actA, { q: '43210' })
      check('search by phone finds it', list.total === 2 && list.rows[0].name.startsWith('Riya'), `${list.total}`)

      await throws(tx, 'accountant cannot create enquiries', () => createEnquiry(tx, { ...actA, role: 'accountant' }, { person: { firstName: 'X', phone: '9111111111' } }), /Forbidden/)

      await applyTenant(tx, { userId: ub.id, role: 'counselor', branchId: b.id }).catch(() => {})
      await tx.execute(sql`reset role`)
      await applyTenant(tx, actB)
      const other = await listEnquiries(tx, actB, {})
      check('branch B cannot see branch A enquiries (RLS)', other.total === 0)
      await throws(tx, 'branch B cannot move branch A enquiry', () => transitionEnquiry(tx, actB, { enquiryId: r1.enquiry.id, to: 'dead' }), /not found/)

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
