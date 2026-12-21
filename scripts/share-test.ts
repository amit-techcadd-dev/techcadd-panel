// Branches working together, against the real DB in ONE rolled-back transaction.
// 1. Shared student: Mohali asks, Phagwara accepts into its batch; Phagwara sees only that student (no fees), and the
//    classes taken there count for the certificate at Mohali.
// 2. Own work only: a counselor of Mohali also working in Phagwara sees there only the leads that are theirs.
import { eq, sql } from 'drizzle-orm'
import { db, pool } from '../lib/db/client'
import { branches, departments, enquiries, lookups, users } from '../lib/db/schema'
import { applyTenant, type Actor, type Tx } from '../lib/db/withTenant'
import { createBatch, createSession, markAttendance } from '../modules/academics/service'
import { recordPayment } from '../modules/fees/service'
import { getEligibility } from '../modules/certificates/service'
import { createRegistration, listRegistrations } from '../modules/registrations/service'
import { acceptShare, askShare, declineShare, listShares, placeShare } from '../modules/registrations/shares'
import { BRANCH_WIDE_ROLES, sharedAccess, shareStaff } from '../modules/branches/service'
import { setUserRoles } from '../modules/users/service'
import { readFileSync } from 'node:fs'

class Rollback extends Error {}
let failed = 0
const check = (n: string, ok: boolean, x = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x ? ' - ' + x : ''}`); if (!ok) failed++ }
async function throws(tx: Tx, name: string, fn: () => Promise<unknown>, match?: RegExp) {
  await tx.execute(sql`savepoint sp`)
  try { await fn(); check(name, false, 'expected error') }
  catch (e) { await tx.execute(sql`rollback to savepoint sp`); const msg = String(e); check(name, !match || match.test(msg), match ? msg.slice(0, 120) : '') }
}
const as = async (tx: Tx, a: Actor) => { await tx.execute(sql`reset role`); await applyTenant(tx, a) }
const n = async (tx: Tx, q: ReturnType<typeof sql>) => (await tx.execute<{ n: number }>(q)).rows[0].n

async function main() {
  try {
    await db.transaction(async (tx) => {
      const [a] = await tx.insert(branches).values({ code: 'SHA', name: 'Share Mohali', status: 'active' }).returning()
      const [b] = await tx.insert(branches).values({ code: 'SHB', name: 'Share Phagwara', status: 'active' }).returning()
      const mk = async (name: string, branchId: string) => (await tx.insert(users).values({ branchId, name, email: `${name}@share.test.invalid`, passwordHash: 'x' }).returning())[0]
      const [ua, ub, uc, ux] = [await mk('mgra', a.id), await mk('mgrb', b.id), await mk('couns', a.id), await mk('other', b.id)]
      const [dept] = await tx.select().from(departments).limit(1)
      const [cash] = await tx.select().from(lookups).where(eq(lookups.value, 'Cash'))
      const mgrA: Actor = { userId: ua.id, role: 'branch_manager', branchId: a.id }
      const mgrB: Actor = { userId: ub.id, role: 'branch_manager', branchId: b.id }
      const counselorA: Actor = { userId: uc.id, role: 'counselor', branchId: a.id }
      await as(tx, mgrA)

      // ---- 1. shared student
      const reg = await createRegistration(tx, counselorA, { person: { firstName: 'Shared', lastName: 'Student', phone: '9822200001' }, departmentId: dept.id, totalFee: 2000000, enrollmentDate: '2026-07-01' })
      await recordPayment(tx, counselorA, { registrationId: reg.id, amount: 500000, modeId: cash.id, nextInstallmentDate: '2026-11-01', nextInstallmentAmount: 500000 })
      const other = await createRegistration(tx, counselorA, { person: { firstName: 'Private', phone: '9822200002' }, departmentId: dept.id, totalFee: 100000, enrollmentDate: '2026-07-01' })
      await throws(tx, 'not to its own branch', () => askShare(tx, mgrA, { registrationId: reg.id, toBranchId: a.id, note: 'Same branch please' }), /own branch/)
      await throws(tx, 'a reason is needed', () => askShare(tx, mgrA, { registrationId: reg.id, toBranchId: b.id, note: '' }), /why/i)
      const s = await askShare(tx, mgrA, { registrationId: reg.id, toBranchId: b.id, mode: 'classroom', schedule: 'Tue, Thu', note: 'Lives near Phagwara' })
      await throws(tx, 'one open request per branch', () => askShare(tx, mgrA, { registrationId: reg.id, toBranchId: b.id, note: 'Asking again' }), /already shared/)

      await as(tx, mgrB)
      check('before accepting, Phagwara does not see the student', (await n(tx, sql`select count(*)::int as n from registrations where id = ${reg.id}`)) === 0)
      check('Phagwara sees the request coming in', (await listShares(tx, mgrB)).some((x) => x.id === s.id && x.direction === 'in' && x.status === 'pending'))
      const bb = await createBatch(tx, mgrB, { name: 'Phagwara evening', departmentId: dept.id, capacity: 5 })
      await throws(tx, 'the home branch cannot accept its own request', async () => { await as(tx, mgrA); await acceptShare(tx, mgrA, s.id, bb.id, null) }, /comes to/)
      await as(tx, mgrB)
      await acceptShare(tx, mgrB, s.id, bb.id, 'Tue/Thu evening')
      check('accepted: the student is in the Phagwara batch', (await n(tx, sql`select count(*)::int as n from batch_members where batch_id = ${bb.id} and registration_id = ${reg.id}`)) === 1)
      check('Phagwara now sees the shared student', (await n(tx, sql`select count(*)::int as n from registrations where id = ${reg.id}`)) === 1)
      check('... but not Mohali’s other students', (await n(tx, sql`select count(*)::int as n from registrations where id = ${other.id}`)) === 0)
      check('... nor the student’s fees', (await n(tx, sql`select count(*)::int as n from payments where registration_id = ${reg.id}`)) === 0)
      check('the shared student is not in Phagwara’s registrations list', !(await listRegistrations(tx, mgrB, { limit: 100 })).rows.some((r) => r.id === reg.id))
      const ses = await createSession(tx, mgrB, { batchId: bb.id, sessionDate: '2026-09-01' })
      await markAttendance(tx, mgrB, ses.id, [{ registrationId: reg.id, present: true }])

      await as(tx, mgrA)
      check('Mohali sees the attendance taken at Phagwara', (await n(tx, sql`select count(*)::int as n from attendance where registration_id = ${reg.id}`)) === 1)
      const el = await getEligibility(tx, reg.id)
      check('the class at Phagwara counts for the certificate at Mohali', el.sessionsTotal === 1 && el.attendancePct === 100, JSON.stringify(el))
      check('Mohali sees it going out, accepted', (await listShares(tx, mgrA)).some((x) => x.id === s.id && x.direction === 'out' && x.status === 'accepted'))

      // declined and cancelled requests
      const s2 = await askShare(tx, mgrA, { registrationId: other.id, toBranchId: b.id, mode: 'online', note: 'Online classes from home' })
      await as(tx, mgrB)
      await declineShare(tx, mgrB, s2.id, 'No online batch')
      await as(tx, mgrA)
      check('Phagwara turned it down', (await listShares(tx, mgrA)).find((x) => x.id === s2.id)?.status === 'declined')
      const s3 = await askShare(tx, mgrA, { registrationId: other.id, toBranchId: b.id, note: 'Asking once more' })
      await declineShare(tx, mgrA, s3.id, 'Not needed now')
      check('Mohali took its own request back (cancelled)', (await listShares(tx, mgrA)).find((x) => x.id === s3.id)?.status === 'cancelled')

      // the Student Requests way: Phagwara's counselor accepts (no batch), then its academic manager assigns the trainer's batch
      const s4 = await askShare(tx, mgrA, { registrationId: other.id, toBranchId: b.id, note: 'Weekend classes at Phagwara' })
      const counselorB: Actor = { userId: ux.id, role: 'counselor', branchId: b.id }
      const amB: Actor = { userId: ux.id, role: 'academic_manager', branchId: b.id }
      await as(tx, amB)
      await throws(tx, 'the academic manager does not accept (the counselor does)', () => acceptShare(tx, amB, s4.id, null, null), /Forbidden/)
      await as(tx, counselorB)
      await throws(tx, 'the counselor cannot pick the batch', () => acceptShare(tx, counselorB, s4.id, bb.id, null), /Forbidden/)
      await acceptShare(tx, counselorB, s4.id, null, 'Saturdays')
      const s4row = (await listShares(tx, counselorB)).find((x) => x.id === s4.id)
      check('accepted by the counselor, waiting for a batch', s4row?.status === 'accepted' && !s4row.batch)
      await throws(tx, 'the counselor cannot assign the trainer', () => placeShare(tx, counselorB, s4.id, bb.id), /Forbidden/)
      await as(tx, amB)
      await placeShare(tx, amB, s4.id, bb.id)
      check('the academic manager put the student in the batch', (await n(tx, sql`select count(*)::int as n from batch_members where batch_id = ${bb.id} and registration_id = ${other.id}`)) === 1)
      check('the share records the batch', (await tx.execute<{ batch_id: string }>(sql`select batch_id from student_shares where id = ${s4.id}`)).rows[0].batch_id === bb.id)

      // ---- 2. own work only in a second branch
      await tx.execute(sql`reset role`)
      await tx.execute(sql`insert into user_branches (user_id, branch_id) values (${uc.id}, ${b.id})`)
      const [acc] = (await tx.execute<{ access: string }>(sql`select access from user_branches where user_id = ${uc.id} and branch_id = ${b.id}`)).rows
      check('a newly shared person gets own work only', acc.access === 'own')
      const lead = async (no: string, phone: string, by: string) => {
        const [p] = (await tx.execute<{ id: string }>(sql`insert into persons (branch_id, first_name, phone, phone_norm) values (${b.id}, 'Lead', ${phone}, ${phone}) returning id`)).rows
        return (await tx.insert(enquiries).values({ enquiryNo: no, branchId: b.id, personId: p.id, createdBy: by }).returning())[0]
      }
      const mine = await lead('ENQ-SHB-T1', '9822200010', uc.id), theirs = await lead('ENQ-SHB-T2', '9822200011', ux.id)
      const inB: Actor = { userId: uc.id, role: 'counselor', branchId: b.id, ownOnly: true }
      await as(tx, inB)
      const seen = (await tx.execute<{ id: string }>(sql`select id from enquiries where id in (${mine.id}, ${theirs.id})`)).rows.map((r) => r.id)
      check('own work only: sees their own lead in Phagwara, not a colleague’s', seen.length === 1 && seen[0] === mine.id, JSON.stringify(seen))
      await as(tx, { ...inB, ownOnly: false })
      check('full access: sees every lead in Phagwara', (await n(tx, sql`select count(*)::int as n from enquiries where id in (${mine.id}, ${theirs.id})`)) === 2)

      // ---- 3. an academic manager working in two branches sees the second branch's students
      const phg = await createRegistration(tx, counselorB, { person: { firstName: 'Phagwara', lastName: 'Own', phone: '9822200020' }, departmentId: dept.id, totalFee: 100000, enrollmentDate: '2026-07-01' })
      await tx.execute(sql`reset role`)
      const acad = await mk('acad', a.id)
      await tx.execute(sql`insert into user_roles (user_id, role) values (${acad.id}, 'academic_manager'), (${uc.id}, 'counselor')`)
      await as(tx, { userId: ua.id, role: 'super_admin', branchId: null })
      const shared = await shareStaff(tx, { userId: ua.id, role: 'super_admin', branchId: null }, b.id, acad.id)
      check('an academic manager shared with a second branch gets full access there', shared.access === 'full')
      const amIn: Actor = { userId: acad.id, role: 'academic_manager', roles: ['academic_manager'], branchId: b.id, ownOnly: false }
      await as(tx, amIn)
      check('... and sees that branch’s students in Registration', (await listRegistrations(tx, amIn, { limit: 100 })).rows.some((r) => r.id === phg.id))
      await as(tx, { ...amIn, ownOnly: true })
      check('(own work only would show none of them: none was admitted by them)', !(await listRegistrations(tx, { ...amIn, ownOnly: true }, { limit: 100 })).rows.some((r) => r.id === phg.id))
      check('a counselor now gets what their role allows (0193); a branch manager still own work', sharedAccess(['counselor']) === 'full' && sharedAccess(['accountant', 'academic_manager']) === 'full' && sharedAccess(['counselor', 'branch_manager']) === 'own')
      // migration 0106 mends shares made before: own -> full for such roles, unless head office picked own by hand
      await tx.execute(sql`reset role`)
      const ub2 = await mk('acad2', a.id)
      await tx.execute(sql`insert into user_roles (user_id, role) values (${ub2.id}, 'academic_manager')`)
      await tx.execute(sql`update user_branches set access = 'own' where user_id = ${acad.id} and branch_id = ${b.id}`)
      await tx.execute(sql`insert into user_branches (user_id, branch_id, access) values (${ub2.id}, ${b.id}, 'own')`)
      await tx.execute(sql`insert into audit_logs (action, entity, entity_id, after) values ('set_staff_access', 'branch', ${b.id}, ${JSON.stringify({ userId: ub2.id, access: 'own' })}::jsonb)`)
      await tx.execute(sql.raw(readFileSync('lib/db/migrations/0106_branch_wide_shared_staff.sql', 'utf8')))
      const after = Object.fromEntries((await tx.execute<{ user_id: string; access: string }>(sql`select user_id, access from user_branches where branch_id = ${b.id}`)).rows.map((r) => [r.user_id, r.access]))
      check('migration: the academic manager’s old share becomes full access', after[acad.id] === 'full')
      check('migration: an own-work choice made by hand is kept; a counselor stays own', after[ub2.id] === 'own' && after[uc.id] === 'own', JSON.stringify(after))
      // migration 0193: shares follow the role; a hand-picked own work stays
      await tx.execute(sql.raw(readFileSync('lib/db/migrations/0193_shared_access_by_role.sql', 'utf8')))
      const after93 = Object.fromEntries((await tx.execute<{ user_id: string; access: string }>(sql`select user_id, access from user_branches where branch_id = ${b.id}`)).rows.map((r) => [r.user_id, r.access]))
      check('migration 0193: the counselor now sees what their role allows; own work picked by hand stays', after93[uc.id] === 'full' && after93[ub2.id] === 'own', JSON.stringify(after93))

      // ---- 4. no one gets more in the other branch than meant (security)
      const sup: Actor = { userId: ua.id, role: 'super_admin', branchId: null }
      const access = async (userId: string) => (await as(tx, sup), await tx.execute<{ access: string }>(sql`select access from user_branches where user_id = ${userId} and branch_id = ${b.id}`)).rows[0]?.access
      const staff = async (name: string, roles: string[]) => {
        await tx.execute(sql`reset role`)
        const u = await mk(name, a.id)
        await tx.execute(sql`update users set branch_made = true where id = ${u.id}`) // Mohali made the login, so Mohali's manager may change it
        for (const r of roles) await tx.execute(sql`insert into user_roles (user_id, role) values (${u.id}, ${r})`)
        await as(tx, sup)
        return u
      }
      const mixed = await staff('mixed', ['counselor', 'accountant'])
      check('counselor + accountant: what their roles allow there (0193)', (await shareStaff(tx, sup, b.id, mixed.id)).access === 'full' && (await access(mixed.id)) === 'full')
      const bm = await staff('bm', ['branch_manager'])
      check('a branch manager is not handed another branch to run (head office opens it by hand)', (await shareStaff(tx, sup, b.id, bm.id)).access === 'own')
      const accu = await staff('accu', ['accountant'])
      await shareStaff(tx, sup, b.id, accu.id)
      check('an accountant gets full access', (await access(accu.id)) === 'full')
      await tx.execute(sql`update user_branches set access = 'own' where user_id = ${accu.id} and branch_id = ${b.id}`)
      check('sharing again reports what is stored, not a guess', (await shareStaff(tx, sup, b.id, accu.id)).access === 'own')
      await tx.execute(sql`update user_branches set access = 'full' where user_id = ${accu.id} and branch_id = ${b.id}`)
      // Mohali's manager turns the accountant into a counselor: Phagwara must not get a counselor who sees all its leads
      await as(tx, { ...mgrA, roles: ['branch_manager'] })
      await setUserRoles(tx, { ...mgrA, roles: ['branch_manager'] }, accu.id, ['counselor'])
      check('home branch changes the roles: their full access in the other branch falls back to own work', (await access(accu.id)) === 'own')
      await as(tx, { ...mgrA, roles: ['branch_manager'] })
      await setUserRoles(tx, { ...mgrA, roles: ['branch_manager'] }, accu.id, ['accountant'])
      check('...and the home branch cannot open the other branch to them again', (await access(accu.id)) === 'own')
      await as(tx, sup)
      await setUserRoles(tx, sup, accu.id, ['accountant', 'academic_manager']) // (from the accountant mgrA gave back)
      check('head office making someone a branch-wide role opens their other branches', (await access(accu.id)) === 'full')
      await setUserRoles(tx, sup, accu.id, ['academic_manager'])
      check('taking a role away leaves access as it is', (await access(accu.id)) === 'full')
      await setUserRoles(tx, sup, accu.id, ['academic_manager', 'counselor'])
      check('head office adding a counselor role: still what the roles allow', (await access(accu.id)) === 'full')
      await setUserRoles(tx, sup, accu.id, ['academic_manager', 'branch_manager'])
      check('head office making them a branch manager: back to own work (the other branch is opened by hand)', (await access(accu.id)) === 'own')
      // the shared person cannot open the branch up for themselves
      await as(tx, { userId: accu.id, role: 'academic_manager', branchId: b.id, ownOnly: true })
      await tx.execute(sql`savepoint sp`)
      let wrote = 0
      try { wrote = (await tx.execute(sql`update user_branches set access = 'full' where user_id = ${accu.id}`)).rowCount ?? 0 } catch { /* refused */ }
      await tx.execute(sql`rollback to savepoint sp`)
      check('a shared person cannot give themselves full access', wrote === 0)
      await as(tx, sup)
      // migration 0107 mends what 0106 opened too wide, keeping full access head office gave by hand
      await tx.execute(sql`reset role`)
      await tx.execute(sql`update user_branches set access = 'full' where user_id in (${mixed.id}, ${bm.id}) and branch_id = ${b.id}`)
      await tx.execute(sql`insert into audit_logs (action, entity, entity_id, after) values ('set_staff_access', 'branch', ${b.id}, ${JSON.stringify({ userId: bm.id, access: 'full' })}::jsonb)`)
      await tx.execute(sql.raw(readFileSync('lib/db/migrations/0107_shared_access_follows_roles.sql', 'utf8').split('--> statement-breakpoint').pop()!))
      check('0107 re-run under 0193: counselor + accountant keep full; a branch manager opened by hand stays full', (await access(mixed.id)) === 'full' && (await access(bm.id)) === 'full')
      const keys = ['branch_manager', 'academic_manager', 'accountant', 'support', 'helpdesk', 'printing', 'counselor', 'online_counselor', 'trainer', 'hr', 'employee', 'telecaller', 'front_desk', 'marketing']
      const wide = (await tx.execute<{ r: string[] }>(sql`select array(select k from unnest(${`{${keys.join()}}`}::text[]) k where app_branch_wide_role(k) order by k) as r`)).rows[0].r.join()
      check('TS and SQL agree on who gets full access', wide === keys.filter((k) => sharedAccess([k]) === 'full').sort().join() && BRANCH_WIDE_ROLES.every((k) => sharedAccess([k]) === 'full'), wide)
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
