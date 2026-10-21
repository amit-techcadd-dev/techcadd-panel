// The delete buttons (modules/ops/remove.ts), against the real DB in ONE rolled-back transaction, acting as each role
// under row-level security. Then a branch delete, which runs on the owner connection (its rows are cleaned up after).
import { eq, sql } from 'drizzle-orm'
import { db, pool } from '../lib/db/client'
import { branches, departments, users } from '../lib/db/schema'
import { applyTenant, type Actor, type Tx } from '../lib/db/withTenant'
import { createRegistration } from '../modules/registrations/service'
import { acceptTransferIn, requestTransfer } from '../modules/registrations/transfer'
import { acceptShare, askShare } from '../modules/registrations/shares'
import { removeBranch, removeRecord } from '../modules/ops/remove'
import { listRecycle } from '../modules/ops/recycle'
import { purgeArchived, restoreArchived } from '../modules/ops/archive'

class Rollback extends Error {}
let failed = 0
const check = (n: string, ok: boolean, x = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x ? ' - ' + x : ''}`); if (!ok) failed++ }
async function throws(tx: Tx, name: string, fn: () => Promise<unknown>, match?: RegExp) {
  await tx.execute(sql`savepoint sp`)
  try { await fn(); check(name, false, 'expected error') }
  catch (e) { await tx.execute(sql`rollback to savepoint sp`); const msg = String(e); check(name, !match || match.test(msg), match ? msg.slice(0, 140) : '') }
}
const as = async (tx: Tx, a: Actor) => { await tx.execute(sql`reset role`); await applyTenant(tx, a) }
const owner = async (tx: Tx) => { await tx.execute(sql`reset role`) }
const gone = async (tx: Tx, table: string, id: string) => { await owner(tx); return (await tx.execute(sql`select 1 from ${sql.raw(table)} where id = ${id}`)).rows.length === 0 }

async function main() {
  try {
    await db.transaction(async (tx) => {
      const [a] = await tx.insert(branches).values({ code: 'RMA', name: 'Remove Mohali', status: 'active' }).returning()
      const [b] = await tx.insert(branches).values({ code: 'RMB', name: 'Remove Phagwara', status: 'active' }).returning()
      const mk = async (name: string, branchId: string | null) => (await tx.insert(users).values({ branchId, name, email: `${name}@remove.test.invalid`, passwordHash: 'x' }).returning())[0]
      const [ua, ub, uc, us] = [await mk('mgra', a.id), await mk('cb', b.id), await mk('ca', a.id), await mk('super', null)]
      const [dept] = await tx.select().from(departments).limit(1)
      const mgrA: Actor = { userId: ua.id, role: 'branch_manager', branchId: a.id }
      const counselorA: Actor = { userId: uc.id, role: 'counselor', branchId: a.id }
      const counselorB: Actor = { userId: ub.id, role: 'counselor', branchId: b.id }
      const trainerB: Actor = { userId: ub.id, role: 'trainer', branchId: b.id }
      const superA: Actor = { userId: us.id, role: 'super_admin', branchId: null }
      await as(tx, mgrA)
      const reg = (phone: string) => createRegistration(tx, counselorA, { person: { firstName: 'Del', lastName: phone, phone }, departmentId: dept.id, totalFee: 100000, enrollmentDate: '2026-07-01' })

      // ---- transfer requests: a waiting one can go, an accepted one cannot
      const r1 = await reg('9833300001'), r2 = await reg('9833300002')
      const t1 = await requestTransfer(tx, mgrA, { registrationId: r1.id, toBranchId: b.id, reason: 'Sent by mistake' })
      const t2 = await requestTransfer(tx, mgrA, { registrationId: r2.id, toBranchId: b.id, reason: 'Family moved' })
      await as(tx, trainerB)
      await throws(tx, 'a trainer cannot delete a transfer request', () => removeRecord(tx, trainerB, 'transfer', t1.id), /Forbidden/)
      await as(tx, counselorB)
      await removeRecord(tx, counselorB, 'transfer', t1.id)
      check('the receiving counselor deleted a waiting transfer request', await gone(tx, 'registration_transfers', t1.id))
      await as(tx, counselorB)
      await tx.execute(sql`select set_config('app.is_super', 'true', true)`)
      await acceptTransferIn(tx, counselorB, t2.id, null)
      await as(tx, mgrA)
      await throws(tx, 'an accepted transfer cannot be deleted', () => removeRecord(tx, mgrA, 'transfer', t2.id), /already moved/)

      // ---- class requests: waiting goes, attending must be ended first
      const r3 = await reg('9833300003'), r4 = await reg('9833300004')
      const s1 = await askShare(tx, mgrA, { registrationId: r3.id, toBranchId: b.id, note: 'Asked by mistake' })
      const s2 = await askShare(tx, mgrA, { registrationId: r4.id, toBranchId: b.id, note: 'Weekend classes there' })
      await removeRecord(tx, mgrA, 'share', s1.id)
      check('the home branch deleted its waiting class request', await gone(tx, 'student_shares', s1.id))
      await as(tx, counselorB)
      await acceptShare(tx, counselorB, s2.id, null, null)
      await throws(tx, 'an attending class request cannot be deleted', () => removeRecord(tx, counselorB, 'share', s2.id), /end the classes first/)

      // ---- tickets (with their messages), certificate requests, internships, help requests
      await owner(tx)
      const [tk] = (await tx.execute<{ id: string }>(sql`insert into support_tickets (branch_id, category, subject, kind, created_by) values (${a.id}, 'it', 'Printer', 'internal', ${uc.id}) returning id`)).rows
      await tx.execute(sql`insert into support_messages (ticket_id, branch_id, author_id, from_staff, body) values (${tk.id}, ${a.id}, ${uc.id}, true, 'It jams')`)
      const [cr] = (await tx.execute<{ id: string }>(sql`insert into certificate_requests (branch_id, registration_id, requested_by) values (${a.id}, ${r3.id}, ${uc.id}) returning id`)).rows
      const [co] = (await tx.execute<{ id: string }>(sql`insert into letter_companies (name, legal_name) values ('Remove Co', 'Remove Co Pvt Ltd') returning id`)).rows
      const [ins] = (await tx.execute<{ id: string }>(sql`insert into internships (branch_id, ref_no, name, designation, from_date, to_date, company_id, created_by) values (${a.id}, 'INT-RM-1', 'Intern', 'Trainee', '2026-07-01', '2026-09-01', ${co.id}, ${uc.id}) returning id`)).rows
      const [ins2] = (await tx.execute<{ id: string }>(sql`insert into internships (branch_id, ref_no, name, designation, from_date, to_date, company_id, offer_issued_at) values (${a.id}, 'INT-RM-2', 'Intern 2', 'Trainee', '2026-07-01', '2026-09-01', ${co.id}, now()) returning id`)).rows
      const [p3] = (await tx.execute<{ person_id: string }>(sql`select person_id from registrations where id = ${r3.id}`)).rows
      const [hr] = (await tx.execute<{ id: string }>(sql`insert into help_requests (branch_id, registration_id, person_id, kind, title, details) values (${a.id}, ${r3.id}, ${p3.person_id}, 'project', 'Help', 'Need help') returning id`)).rows

      await as(tx, counselorA)
      await removeRecord(tx, counselorA, 'ticket', tk.id)
      check('whoever raised an internal ticket deleted it', await gone(tx, 'support_tickets', tk.id))
      check('... with its messages', (await tx.execute(sql`select 1 from support_messages where ticket_id = ${tk.id}`)).rows.length === 0)
      const [arc] = (await tx.execute<{ rows: { table: string }[]; deleted_by: string }>(sql`select rows, deleted_by from recycle_archive where entity_id = ${tk.id}`)).rows
      check('a copy of the ticket and its message waits in the Recycle Bin', arc?.rows.length === 2 && arc.rows[0].table === 'support_tickets' && arc.deleted_by === uc.id)
      await as(tx, counselorA)
      const mine = await listRecycle(tx, counselorA)
      check('the counselor sees what they deleted in the Recycle Bin, with 30 days left', mine.some((r) => r.kind === 'archive' && r.mine && r.daysLeft === 30 && /Printer/.test(r.title)))
      await as(tx, mgrA)
      check('... and not in someone else’s bin (the branch manager without bin rights)', !(await listRecycle(tx, mgrA)).some((r) => /Printer/.test(r.title)))
      await as(tx, counselorA)
      await removeRecord(tx, counselorA, 'cert_request', cr.id)
      check('the counselor deleted their certificate request (nothing issued)', await gone(tx, 'certificate_requests', cr.id))
      await as(tx, counselorA)
      await removeRecord(tx, counselorA, 'internship', ins.id)
      check('an internship with no letter issued was deleted', await gone(tx, 'internships', ins.id))
      await as(tx, mgrA)
      await throws(tx, 'an internship whose letter was issued cannot be deleted', () => removeRecord(tx, mgrA, 'internship', ins2.id), /letter was issued/)
      await throws(tx, 'a counselor cannot delete a student’s help request', async () => { await as(tx, counselorA); await removeRecord(tx, counselorA, 'help_request', hr.id) }, /Forbidden/)
      await as(tx, mgrA)
      await removeRecord(tx, mgrA, 'help_request', hr.id)
      check('the branch manager deleted the help request', await gone(tx, 'help_requests', hr.id))

      // ---- events: only with no sign-ups
      await owner(tx)
      const [ev] = (await tx.execute<{ id: string }>(sql`insert into events (branch_id, kind, title, starts_at, token) values (${a.id}, 'seminar', 'Empty seminar', now(), 'rm-test-token') returning id`)).rows
      await as(tx, counselorA)
      await throws(tx, 'a counselor cannot delete events', () => removeRecord(tx, counselorA, 'event', ev.id), /Forbidden/)
      await as(tx, mgrA)
      await removeRecord(tx, mgrA, 'event', ev.id)
      check('an event nobody signed up for was deleted', await gone(tx, 'events', ev.id))

      // ---- categories: head office, only when unused
      await owner(tx)
      const [d1] = (await tx.execute<{ id: string }>(sql`insert into departments (name) values ('Remove test category') returning id`)).rows
      const [lc] = (await tx.execute<{ id: string }>(sql`insert into lead_categories (name) values ('Remove test leads') returning id`)).rows
      await as(tx, mgrA)
      await throws(tx, 'a branch manager cannot delete a course category', () => removeRecord(tx, mgrA, 'department', d1.id), /Forbidden|not found/)
      await as(tx, superA)
      await throws(tx, 'a course category in use cannot be deleted', () => removeRecord(tx, superA, 'department', dept.id), /cannot be deleted/)
      await as(tx, superA)
      await removeRecord(tx, superA, 'department', d1.id)
      check('head office deleted an unused course category', await gone(tx, 'departments', d1.id))
      await as(tx, superA)
      await removeRecord(tx, superA, 'lead_category', lc.id)
      check('head office deleted an unused lead category', await gone(tx, 'lead_categories', lc.id))
      throw new Rollback()
    })
  } catch (e) {
    if (!(e instanceof Rollback)) { console.error(e); failed++ }
  }

  // ---- branches (owner connection, committed): an empty one goes, one with staff stays
  const [su] = (await pool.query(`select u.id from users u join user_roles r on r.user_id = u.id where r.role = 'super_admin' limit 1`)).rows
  if (su) {
    const superActor: Actor = { userId: su.id, role: 'super_admin', branchId: null }
    const [e] = (await pool.query(`insert into branches (code, name, status) values ('RMX', 'Remove empty', 'setup') returning id`)).rows
    await removeBranch(superActor, e.id)
    check('head office deleted an empty branch', (await pool.query('select 1 from branches where id = $1', [e.id])).rowCount === 0)
    const arc = async () => (await pool.query(`select id from recycle_archive where entity_id = $1`, [e.id])).rows[0]?.id as string | undefined
    const a1 = await arc()
    try { await restoreArchived({ ...superActor, role: 'counselor', branchId: null }, a1!); check('only head office restores another branch’s item', false) } catch (x) { check('only head office restores another branch’s item', /head office/.test(String(x))) }
    await restoreArchived(superActor, a1!)
    check('restored from the Recycle Bin: the branch is back, same id', (await pool.query('select 1 from branches where id = $1', [e.id])).rowCount === 1 && !(await arc()))
    await removeBranch(superActor, e.id)
    try { await purgeArchived({ ...superActor, role: 'branch_manager' }, (await arc())!); check('only head office deletes for good', false) } catch (x) { check('only head office deletes for good', /head office/.test(String(x))) }
    await purgeArchived(superActor, (await arc())!)
    check('head office deleted it for good: nothing left to restore', !(await arc()))
    const [f] = (await pool.query(`insert into branches (code, name, status) values ('RMY', 'Remove staffed', 'setup') returning id`)).rows
    const [fu] = (await pool.query(`insert into users (branch_id, name, email, password_hash) values ($1, 'rm staff', 'rmstaff@remove.test.invalid', 'x') returning id`, [f.id])).rows
    try { await removeBranch(superActor, f.id); check('a branch with staff cannot be deleted', false, 'expected error') }
    catch (x) { check('a branch with staff cannot be deleted', /staff or records/.test(String(x)), String(x).slice(0, 100)) }
    await pool.query('delete from users where id = $1', [fu.id])
    await removeBranch(superActor, f.id)
    await pool.query(`delete from recycle_archive where entity_id = $1`, [f.id])
    try { await removeBranch({ ...superActor, role: 'branch_manager', branchId: f.id }, f.id); check('only head office deletes branches', false) } catch (x) { check('only head office deletes branches', /Forbidden/.test(String(x))) }
  } else console.log('SKIP  branches (no super admin in this database)')

  await pool.end()
  console.log(failed ? `\n${failed} FAILED` : '\nall checks passed (rolled back, DB untouched)')
  process.exitCode = failed ? 1 : 0
}
void eq
main()
