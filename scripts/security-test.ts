// Security fixes from the review, against the real DB in ONE rolled-back transaction.
import { sql } from 'drizzle-orm'
import { db, pool } from '../lib/db/client'
import { branches, departments, users } from '../lib/db/schema'
import { applyTenant, type Actor, type Tx } from '../lib/db/withTenant'
import { branchMatchDetailsIn, branchMatchesIn } from '../modules/people/matches'
import { createRegistration } from '../modules/registrations/service'
import { toCsv } from '../modules/integrations/api'
import { ownsRegistration } from '../modules/portal/study'
import { createNote } from '../modules/teaching/service'
import { askForHelp, chooseHelper, closeHelp, listHelp, offerHelp, withdrawOffer } from '../modules/teaching/service'

class Rollback extends Error {}
let failed = 0
const check = (n: string, ok: boolean, x = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x ? ' - ' + x : ''}`); if (!ok) failed++ }
async function throws(tx: Tx, name: string, fn: () => Promise<unknown>, match?: RegExp) {
  await tx.execute(sql`savepoint sp`)
  try { await fn(); check(name, false, 'expected error') }
  catch (e) { await tx.execute(sql`rollback to savepoint sp`); const msg = String(e); check(name, !match || match.test(msg), match ? msg.slice(0, 140) : '') }
}
const as = async (tx: Tx, a: Actor) => { await tx.execute(sql`reset role`); await applyTenant(tx, a) }
/** The server's own connection (as the lookups run): sees every branch. */
const system = async (tx: Tx) => { await tx.execute(sql`reset role`); await tx.execute(sql`set local role techcadd_app`); await tx.execute(sql`select set_config('app.is_super', 'true', true), set_config('app.role', 'system', true)`) }

async function main() {
  try {
    await db.transaction(async (tx) => {
      const [a] = await tx.insert(branches).values({ code: 'SCA', name: 'Sec A', status: 'active' }).returning()
      const [b] = await tx.insert(branches).values({ code: 'SCB', name: 'Sec B', status: 'active' }).returning()
      const mk = async (name: string, branchId: string) => (await tx.execute(sql`reset role`), await tx.insert(users).values({ branchId, name, email: `${name}@sec.test.invalid`, passwordHash: 'x' }).returning())[0]
      const [ua, ub] = [await mk('fa', a.id), await mk('fb', b.id)]
      const [dept] = await tx.select().from(departments).limit(1)
      const frontA: Actor = { userId: ua.id, role: 'front_desk', branchId: a.id }
      const frontB: Actor = { userId: ub.id, role: 'front_desk', branchId: b.id }

      // ---- 1. branch matching: another branch's person is masked; full details only on request, logged
      await tx.execute(sql`insert into persons (branch_id, first_name, last_name, phone, phone_norm, email, dob, address, father_name)
        values (${a.id}, 'Harpreet', 'Sandhu', '9855500001', '9855500001', 'harpreet@x.test', '2004-04-04', 'House 1, Mohali', 'Gurdev Singh')`)
      await system(tx)
      const fromB = await branchMatchesIn(tx, frontB, { phone: '9855500001' })
      const m = fromB[0]
      check('another branch finds the person', fromB.length === 1 && !m.sameBranch && m.branch === 'Sec A')
      check('... masked: last-name initial and a hidden mobile', m.firstName === 'Harpreet' && m.lastName === 'S.' && m.phone === '98••••••01' && !m.full, `${m.lastName} ${m.phone}`)
      check('... no e-mail, date of birth, address or parents', !m.email && !m.dob && !m.address && !m.fatherName && !m.altPhone)
      const fromA = await branchMatchesIn(tx, frontA, { phone: '9855500001' })
      check('the own branch sees its person in full', fromA[0]?.full === true && fromA[0].email === 'harpreet@x.test' && fromA[0].lastName === 'Sandhu')
      const before = (await tx.execute<{ n: number }>(sql`select count(*)::int as n from audit_logs where action = 'view_person' and entity_id = ${m.personId}`)).rows[0].n
      const full = await branchMatchDetailsIn(tx, frontB, { phone: '9855500001' }, m.personId)
      check('"Use these details" gives the full record', full.full && full.email === 'harpreet@x.test' && full.dob === '2004-04-04' && full.address === 'House 1, Mohali')
      const after = (await tx.execute<{ n: number }>(sql`select count(*)::int as n from audit_logs where action = 'view_person' and entity_id = ${m.personId}`)).rows[0].n
      check('... and the look-up is in the activity log', after === before + 1)
      await throws(tx, 'details only for a person that matches what was typed', () => branchMatchDetailsIn(tx, frontB, { phone: '9855500002' }, m.personId), /does not match/)
      await as(tx, frontA)

      // ---- 2. project help: only the branch, teaching staff and the student — not every staff login
      const role = async (u: { id: string }, r: string) => { await tx.execute(sql`reset role`); await tx.execute(sql`insert into user_roles (user_id, role) values (${u.id}, ${r}) on conflict do nothing`) }
      const [trB, trC, cnA, stU] = [await mk('trainerb', b.id), await mk('trainerc', b.id), await mk('counsa', a.id), await mk('stud', a.id)]
      await role(trB, 'trainer'); await role(trC, 'trainer'); await role(cnA, 'counselor'); await role(ub, 'front_desk')
      const trainerB: Actor = { userId: trB.id, role: 'trainer', branchId: b.id }
      const trainerC: Actor = { userId: trC.id, role: 'trainer', branchId: b.id }
      const counsA: Actor = { userId: cnA.id, role: 'counselor', branchId: a.id }
      await as(tx, counsA)
      const reg = await createRegistration(tx, counsA, { person: { firstName: 'Asker', phone: '9855500009' }, departmentId: dept.id, totalFee: 100000, enrollmentDate: '2026-07-01' })
      await tx.execute(sql`reset role`); await tx.execute(sql`update persons set user_id = ${stU.id} where id = ${reg.personId}`)
      const student: Actor = { userId: stU.id, role: 'student', branchId: a.id, personId: reg.personId }
      await as(tx, student)
      const hr = await askForHelp(tx, student, { kind: (await import('../modules/teaching/service')).HELP_KINDS[0].key, title: 'Stuck on React hooks', details: 'useEffect runs twice' })
      const seen = async (who: Actor) => { await as(tx, who); return (await tx.execute<{ n: number }>(sql`select count(*)::int as n from help_requests where id = ${hr.id}`)).rows[0].n === 1 }
      check('a trainer of another branch sees the open request (to offer help)', await seen(trainerB))
      check('the student\'s branch sees it', await seen(counsA))
      check('front desk of another branch does not', !(await seen(frontB)))
      await as(tx, frontB)
      await throws(tx, 'non-teaching staff cannot offer', () => tx.execute(sql`insert into help_offers (request_id, trainer_id) values (${hr.id}, ${ub.id})`), /Failed query|row-level security/)
      await throws(tx, 'nor change a request of another branch', async () => { const r = await tx.execute(sql`update help_requests set status = 'cancelled' where id = ${hr.id} returning id`); if (!r.rows.length) throw new Error('row-level security: no row') }, /row-level security/)
      await as(tx, trainerB)
      await offerHelp(tx, trainerB, hr.id, 'I can help on Saturday')
      await as(tx, trainerC)
      await offerHelp(tx, trainerC, hr.id, 'Me too')
      await throws(tx, 'a trainer cannot remove another trainer\'s offer', async () => { const r = await tx.execute(sql`delete from help_offers where request_id = ${hr.id} and trainer_id = ${trB.id} returning 1`); if (!r.rows.length) throw new Error('row-level security: no row') }, /row-level security/)
      await withdrawOffer(tx, trainerC, hr.id)
      await as(tx, student)
      check('the student sees their request and the one offer left', (await listHelp(tx, student)).some((x) => x.id === hr.id) && (await tx.execute<{ n: number }>(sql`select count(*)::int as n from help_offers where request_id = ${hr.id}`)).rows[0].n === 1)
      await chooseHelper(tx, student, hr.id, trB.id)
      check('assigned: another trainer no longer sees it', !(await seen(trainerC)))
      check('the chosen trainer still does', await seen(trainerB))
      await as(tx, trainerB)
      await closeHelp(tx, trainerB, hr.id, 'done')
      check('the chosen trainer marks it done', (await tx.execute<{ status: string }>(sql`select status from help_requests where id = ${hr.id}`)).rows[0]?.status === 'done')

      // ---- 3. small hardening: note links, CSV formulas, malformed ids
      await as(tx, trainerB)
      await throws(tx, 'a note link must be a web address (javascript: refused)', () => createNote(tx, trainerB, { title: 'x', url: 'javascript:alert(1)' } as never), /http/)
      await throws(tx, '... and data: refused', () => createNote(tx, trainerB, { title: 'x', url: 'data:text/html,<b>hi</b>' } as never), /http/)
      const csv = toCsv([{ a: '=HYPERLINK("http://x")', b: '-500', c: '+91 98', d: '@SUM(1)', e: 'Riya', f: -12.5 }], ['a', 'b', 'c', 'd', 'e', 'f'])
      const cells = csv.split('\r\n')[1]
      check('CSV: formulas shown as text, plain numbers kept', cells.startsWith(`"'=HYPERLINK`) && cells.includes(',-500,') && cells.includes(",'+91 98,") && cells.includes(",'@SUM(1),") && cells.endsWith(',Riya,-12.5'), cells)
      check('a malformed id is "not found", never a database error', (await ownsRegistration(tx, '-'.repeat(36))) === false)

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
