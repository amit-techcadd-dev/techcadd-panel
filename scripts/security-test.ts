// Security fixes from the review, against the real DB in ONE rolled-back transaction.
import { sql } from 'drizzle-orm'
import { db, pool } from '../lib/db/client'
import { branches, departments, users } from '../lib/db/schema'
import { applyTenant, type Actor, type Tx } from '../lib/db/withTenant'
import { branchMatchDetailsIn, branchMatchesIn } from '../modules/people/matches'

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
      const mk = async (name: string, branchId: string) => (await tx.insert(users).values({ branchId, name, email: `${name}@sec.test.invalid`, passwordHash: 'x' }).returning())[0]
      const [ua, ub] = [await mk('fa', a.id), await mk('fb', b.id)]
      const [dept] = await tx.select().from(departments).limit(1)
      void dept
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
