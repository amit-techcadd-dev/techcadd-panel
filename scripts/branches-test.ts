// Branch codes generated from the city, in ONE rolled-back transaction.
import { eq, sql } from 'drizzle-orm'
import { db, pool } from '../lib/db/client'
import { codeForCity, nextFreeCode } from '../lib/branch-code'
import { branches, users } from '../lib/db/schema'
import { applyTenant, type Actor, type Tx } from '../lib/db/withTenant'
import { createBranch } from '../modules/branches/service'

class Rollback extends Error {}
let failed = 0
const check = (n: string, ok: boolean, x = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x ? ' - ' + x : ''}`); if (!ok) failed++ }
async function throws(tx: Tx, name: string, fn: () => Promise<unknown>, match?: RegExp) {
  await tx.execute(sql`savepoint sp`)
  try { await fn(); check(name, false, 'expected error') }
  catch (e) {
    await tx.execute(sql`rollback to savepoint sp`)
    const msg = String(e) + ' ' + String((e as { cause?: unknown }).cause ?? '')
    check(name, !match || match.test(msg), match ? msg.slice(0, 100).replace(/\s+/g, ' ') : '')
  }
}

async function main() {
  check('known cities use their usual short form', codeForCity('Ludhiana') === 'LDH' && codeForCity(' jalandhar ') === 'JAL' && codeForCity('AMRITSAR') === 'ASR' && codeForCity('Mohali') === 'MOH')
  check('other cities: first letter + next consonants', codeForCity('Nawanshahr') === 'NWN' && codeForCity('Sangrur') === 'SNG', `${codeForCity('Nawanshahr')} ${codeForCity('Sangrur')}`)
  check('too short / no letters gives no code', codeForCity('7') === '' && codeForCity('') === '')
  check('a taken code gets the next number', nextFreeCode('LDH', ['LDH']) === 'LDH2' && nextFreeCode('LDH', ['ldh', 'LDH2']) === 'LDH3' && nextFreeCode('LDH', []) === 'LDH')

  try {
    await db.transaction(async (tx) => {
      const [u] = await tx.insert(users).values({ name: 'Sup', email: 'br@test.invalid', passwordHash: 'x' }).returning()
      const sup: Actor = { userId: u.id, role: 'super_admin', branchId: null }
      await applyTenant(tx, sup)

      const seeded = await tx.select().from(branches).where(sql`${branches.code} in ('LDH','JAL','ASR','CHD','MOH','HSP','PGW')`)
      check('the 7 institute branches exist with their cities', seeded.length === 7 && seeded.every((b) => b.city && b.name === `Techcadd ${b.city}`), seeded.map((b) => b.code).join(','))

      const a = await createBranch(tx, sup, { city: 'nawanshahr' })
      check('new branch: code from the city, city title-cased, default name', a.code === 'NWN' && a.city === 'Nawanshahr' && a.name === 'Techcadd Nawanshahr', `${a.code} ${a.city} ${a.name}`)
      const b = await createBranch(tx, sup, { city: 'Nawanshahr', name: 'Techcadd Nawanshahr Road 2' })
      check('second branch in the same city gets NWN2 and keeps its own name', b.code === 'NWN2' && b.name === 'Techcadd Nawanshahr Road 2')
      const c = await createBranch(tx, sup, { city: 'Ludhiana', name: 'Techcadd Ludhiana Model Town' })
      check('Ludhiana again (LDH is taken) gets LDH2', c.code === 'LDH2')
      await tx.update(branches).set({ isActive: false }).where(eq(branches.id, b.id))
      const d = await createBranch(tx, sup, { city: 'Nawanshahr', name: 'Techcadd Nawanshahr 3' })
      check('a deactivated branch keeps its code (never reused)', d.code === 'NWN3')

      await throws(tx, 'a city is required', () => createBranch(tx, sup, { city: '' }), /City is required/)
      await throws(tx, 'digits are not a city', () => createBranch(tx, sup, { city: '1234' }), /city name/)
      await tx.execute(sql`reset role`)
      const mgr: Actor = { userId: u.id, role: 'branch_manager', branchId: a.id }
      await applyTenant(tx, mgr)
      await throws(tx, 'only a super admin adds branches', () => createBranch(tx, mgr, { city: 'Patiala' }), /Forbidden/)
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
