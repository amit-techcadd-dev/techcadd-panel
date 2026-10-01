// Branches: code from the city, full required details, certificate code, the branch admin login and its e-mail.
// One rolled-back transaction; no e-mail is sent here (welcomeMessage is pure).
import { and, eq, sql } from 'drizzle-orm'
import { db, pool } from '../lib/db/client'
import { verifyPassword } from '../lib/auth/password'
import { codeForCity, nextFreeCode } from '../lib/branch-code'
import { nextCertNo } from '../lib/numbering'
import { branches, userRoles, users } from '../lib/db/schema'
import { applyTenant, type Actor, type Tx } from '../lib/db/withTenant'
import { createBranch, resetBranchLogin, type CreateBranchInput } from '../modules/branches/service'
import { welcomeMessage } from '../modules/branches/welcome'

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
const full = (o: Partial<CreateBranchInput> = {}): CreateBranchInput => ({
  name: 'Techcadd Nawanshahr', city: 'nawanshahr', address: 'SCO 5, Banga Road', state: 'punjab', pincode: '144 514',
  phone: '+91 98765 43210', email: `nws.${Date.now()}@branches.test.invalid`, ...o,
})

async function main() {
  check('known cities use their usual short form', codeForCity('Ludhiana') === 'LDH' && codeForCity(' jalandhar ') === 'JAL' && codeForCity('AMRITSAR') === 'ASR' && codeForCity('Mohali') === 'MOH')
  check('other cities: first letter + next consonants', codeForCity('Nawanshahr') === 'NWN' && codeForCity('Sangrur') === 'SNG')
  check('a taken code gets the next number', nextFreeCode('LDH', ['LDH']) === 'LDH2' && nextFreeCode('LDH', ['ldh', 'LDH2']) === 'LDH3')

  try {
    await db.transaction(async (tx) => {
      const [u] = await tx.insert(users).values({ name: 'Sup', email: 'br@test.invalid', passwordHash: 'x' }).returning()
      const sup: Actor = { userId: u.id, role: 'super_admin', branchId: null }
      await applyTenant(tx, sup)

      const seeded = await tx.select().from(branches).where(sql`${branches.code} in ('LDH','JAL','ASR','CHD','MOH','HSP','PGW')`)
      check('the 7 institute branches exist with city, state and certificate code', seeded.length === 7 && seeded.every((b) => b.city && b.state && b.certCode === b.code))

      const r = await createBranch(tx, sup, full({ adminPassword: 'Chosen-by-admin-42' }))
      const b = r.branch
      check('code from the city; city/state title-cased; PIN and phone normalised', b.code === 'NWN' && b.city === 'Nawanshahr' && b.state === 'Punjab' && b.pincode === '144514' && b.phone === '9876543210', JSON.stringify({ c: b.code, s: b.state, p: b.pincode, ph: b.phone }))
      check('certificate code defaults to the branch code', b.certCode === 'NWN')
      const [admin] = await tx.select().from(users).where(eq(users.email, b.email!))
      const roles = await tx.select().from(userRoles).where(eq(userRoles.userId, admin.id))
      check('a branch admin login is created for the branch e-mail, in that branch', admin.branchId === b.id && roles.map((x) => x.role).join() === 'branch_manager' && admin.name === 'Techcadd Nawanshahr Admin')
      check('the password the admin typed is the one that works, and must be changed at first sign-in', await verifyPassword(admin.passwordHash, 'Chosen-by-admin-42') && admin.mustChangePassword && r.login.password === 'Chosen-by-admin-42')

      const gen = await createBranch(tx, sup, full({ name: 'Techcadd Nawanshahr Road 2', certCode: 'tcnws2' }))
      check('second branch in the same city: NWN2; a custom certificate code is kept (upper-cased)', gen.branch.code === 'NWN2' && gen.branch.certCode === 'TCNWS2')
      check('no password typed: a strong one is generated', gen.login.password.length >= 12 && /\d/.test(gen.login.password) && /[A-Za-z]/.test(gen.login.password))
      check('certificate numbers use the certificate code', (await nextCertNo(tx, gen.branch.id, gen.branch.certCode!)).startsWith('CERT-TCNWS2-'))

      await throws(tx, 'a certificate code already in use is refused', () => createBranch(tx, sup, full({ certCode: 'TCNWS2' })), /already used/)
      await throws(tx, 'an e-mail that already has a login is refused', () => createBranch(tx, sup, full({ email: b.email! })), /already has a login/)
      await throws(tx, 'a weak admin password is refused', () => createBranch(tx, sup, full({ adminPassword: 'short' })), /Admin password/)
      await throws(tx, 'PIN code must be 6 digits', () => createBranch(tx, sup, full({ pincode: '1234' })), /PIN code/)
      await throws(tx, 'phone must be a 10-digit mobile', () => createBranch(tx, sup, full({ phone: '12345' })), /10-digit/)
      await throws(tx, 'address, state and e-mail are required', () => createBranch(tx, sup, full({ address: '', state: '', email: 'nope' })), /address|State|e-mail/)

      // ---- resend login --------------------------------------------------------------------------
      const again = await resetBranchLogin(tx, sup, b.id)
      const [after] = await tx.select().from(users).where(eq(users.id, admin.id))
      check('resend: a new password works, the old one stops working, change still forced', await verifyPassword(after.passwordHash, again.login.password) && !(await verifyPassword(after.passwordHash, 'Chosen-by-admin-42')) && after.mustChangePassword)
      check('resend signs out older sessions (password version moves)', after.passwordChangedAt.getTime() > admin.passwordChangedAt.getTime() || after.passwordChangedAt.getTime() !== admin.passwordChangedAt.getTime())

      // ---- the e-mail ---------------------------------------------------------------------------
      const m = welcomeMessage({ ...b, name: 'Techcadd <b>Nawanshahr</b>' }, again.login, 'https://erc.techcadd.com')
      check('e-mail goes to the branch address and carries link, username, password and branch details',
        m.to === b.email && m.body.includes('https://erc.techcadd.com/login') && m.body.includes(`Username: ${b.email}`) && m.body.includes(again.login.password) && m.body.includes('NWN') && m.body.includes('144514'))
      check('HTML version escapes names (no markup injection)', m.html.includes('&lt;b&gt;Nawanshahr') && !m.html.includes('<b>Nawanshahr'))

      await tx.execute(sql`reset role`)
      const mgr: Actor = { userId: admin.id, role: 'branch_manager', branchId: b.id }
      await applyTenant(tx, mgr)
      await throws(tx, 'only a super admin adds branches', () => createBranch(tx, mgr, full({ city: 'Patiala' })), /Forbidden/)
      await throws(tx, 'only a super admin resends branch logins', () => resetBranchLogin(tx, mgr, b.id), /Forbidden/)
      void and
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
