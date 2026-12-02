// HR → Employees and the card readers against the LOCAL dev DB, in ONE rolled-back transaction (nothing is kept):
// adding employees (new login or an existing one), duplicate codes / cards, branch isolation, who may add, special
// shifts, and a reader from sign-up to taps (IN / OUT / DONE / TOO_SOON), unknown cards, revoked and removed readers.
// Run: npx dotenv -e .env.local -- tsx --conditions react-server scripts/hr-employees-test.ts
process.env.MESSAGES = 'off'
import { sql } from 'drizzle-orm'
import { db, pool } from '../lib/db/client'
import { branches, hrAttendance, hrUnknownCards, users } from '../lib/db/schema'
import { applyTenant, type Actor, type Tx } from '../lib/db/withTenant'
import { shareStaff } from '../modules/branches/service'
import { DEFAULT_ROLES } from '../lib/auth/permissions'
import {
  approveReader, assignCard, createEmployee, saveProfile, switchOffLeavers, dismissUnknownCard, listEmployees, listReaders, listUnknownCards, readerPing, readerTap,
  registerReader, removeReader, revokeReader, setEmployeeActive, setShiftDays, listShiftDays, updateEmployee,
} from '../modules/hr/employees'

if (!/127\.0\.0\.1:5544|localhost:5544/.test(process.env.DATABASE_URL ?? '')) { console.error('Refusing: DATABASE_URL is not the local dev DB (127.0.0.1:5544)'); process.exit(1) }

class Rollback extends Error {}
let failed = 0
const check = (n: string, ok: boolean, x = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x ? ' - ' + x : ''}`); if (!ok) failed++ }
async function throws(tx: Tx, name: string, fn: () => Promise<unknown>, match?: RegExp) {
  await tx.execute(sql`savepoint sp`)
  try { await fn(); check(name, false, 'expected error') }
  catch (e) {
    await tx.execute(sql`rollback to savepoint sp`)
    const msg = String(e) + ' ' + String((e as { cause?: unknown }).cause ?? '')
    check(name, !match || match.test(msg), match ? msg.slice(0, 140).replace(/\s+/g, ' ') : '')
  }
}
const as = async (tx: Tx, a: Actor) => { await tx.execute(sql`reset role`); await applyTenant(tx, a) }
/** The readers' API runs as the system (withSystem): the same settings, inside this transaction. */
const asSystem = async (tx: Tx) => {
  await tx.execute(sql`reset role`)
  await tx.execute(sql`set local role techcadd_app`)
  await tx.execute(sql`select set_config('app.is_super', 'true', true), set_config('app.role', 'system', true), set_config('app.user_id', '', true), set_config('app.branch_id', '', true)`)
}
const profile = (code: string, card?: string) => ({ empCode: code, cardUid: card ?? null, designation: 'Tester', department: 'QA', joiningDate: '2026-01-05', shiftStart: '09:00', shiftEnd: '18:00' })

async function main() {
  try {
    await db.transaction(async (tx) => {
      // pending readers from earlier runs / real readers would hit the cap: start this transaction without them
      await tx.execute(sql`update hr_readers set status = 'revoked' where status = 'pending'`)
      const [a] = await tx.insert(branches).values({ code: 'HRA', name: 'HR Test A', status: 'active' }).returning()
      const [b] = await tx.insert(branches).values({ code: 'HRB', name: 'HR Test B', status: 'active' }).returning()
      const mk = async (branchId: string | null, email: string, role: string) => {
        const [u] = await tx.insert(users).values({ branchId, name: `HR Test ${email.split('@')[0]}`, email, passwordHash: 'x' }).returning()
        await tx.execute(sql`insert into user_roles (user_id, role) values (${u.id}, ${role})`)
        return u
      }
      const hrA: Actor = { userId: (await mk(a.id, 'hra@test.invalid', 'hr')).id, role: 'hr', branchId: a.id }
      const hrB: Actor = { userId: (await mk(b.id, 'hrb@test.invalid', 'hr')).id, role: 'hr', branchId: b.id }
      const counselorU = await mk(a.id, 'hrc@test.invalid', 'counselor')
      const counselor: Actor = { userId: counselorU.id, role: 'counselor', branchId: a.id }
      const emp: Actor = { userId: (await mk(a.id, 'hre@test.invalid', 'employee')).id, role: 'employee', branchId: a.id }

      // ---- adding employees --------------------------------------------------------------------------------------
      await as(tx, hrA)
      const auto = (await tx.execute<{ emp_code: string; branch_id: string }>(sql`select emp_code, branch_id from hr_employees where user_id = ${counselorU.id}`)).rows[0]
      check('one source of truth: a staff login gets its HR profile from the database, with a code from the branch', !!auto && auto.branch_id === a.id && /-\d{3}$/.test(auto.emp_code))
      const e1 = await createEmployee(tx, hrA, { newLogin: { name: 'HR Test Asha', email: 'hr-test-asha@test.invalid', phone: '9876543210' }, profile: profile('HRT001', 'a1 b2 c3 d4') })
      check('HR adds an employee with a new login (role Employee, one-time password)', !!e1.login && e1.login.roles[0] === 'employee' && e1.login.password.length >= 10)
      const [mustChange] = (await tx.execute<{ m: boolean; role: string }>(sql`select u.must_change_password as m, ur.role from users u join user_roles ur on ur.user_id = u.id where u.id = ${e1.userId}`)).rows
      check('the new login must choose its own password, and holds only Employee', mustChange?.m === true && mustChange.role === 'employee')
      const saved = await saveProfile(tx, hrA, counselorU.id, profile('HRT002'))
      const e2 = { userId: counselorU.id }
      check('Add staff saves the HR details onto that profile (no second profile)', saved && (await listEmployees(tx, hrA)).filter((x) => x.userId === counselorU.id).length === 1)
      const list = await listEmployees(tx, hrA)
      check('the list shows them, card normalised to hex', list.some((x) => x.empCode === 'HRT002') && list.find((x) => x.empCode === 'HRT001')?.cardUid === 'A1B2C3D4')
      await throws(tx, 'the same employee code is refused (any case)', () => createEmployee(tx, hrA, { newLogin: { name: 'HR Test Dup', email: 'hr-test-dup@test.invalid' }, profile: profile('hrt001') }), /code HRT001|already used/i)
      await throws(tx, 'the same card is refused', () => createEmployee(tx, hrA, { newLogin: { name: 'HR Test Dup', email: 'hr-test-dup2@test.invalid' }, profile: profile('HRT009', 'A1B2C3D4') }), /Card A1B2C3D4|already belongs/i)
      await throws(tx, 'a shift that starts and ends at the same time is refused', () => updateEmployee(tx, hrA, e1.userId, { ...profile('HRT001'), shiftEnd: '09:00' }), /same time/)

      // ---- branch isolation and ticks ----------------------------------------------------------------------------
      await as(tx, hrB)
      check('another branch’s HR sees none of them (only their own branch)', (await listEmployees(tx, hrB)).every((x) => x.branchId === b.id))
      await throws(tx, 'another branch cannot change them', () => updateEmployee(tx, hrB, e1.userId, profile('HRT001')), /not found/)
      await throws(tx, 'a card already used in another branch is refused there too', () => createEmployee(tx, hrB, { newLogin: { name: 'HR Test Bee', email: 'hr-test-bee@test.invalid' }, profile: profile('HRB001', 'A1B2C3D4') }), /card|hr_employees_card_uq/i)
      await as(tx, counselor)
      await throws(tx, 'a counselor (no HR ticks) cannot add employees', () => createEmployee(tx, counselor, { newLogin: { name: 'HR Test No', email: 'hr-test-no@test.invalid' }, profile: profile('HRT020') }), /Forbidden/)
      await throws(tx, 'a counselor cannot see the employee list', () => listEmployees(tx, counselor), /Forbidden/)
      await as(tx, emp)
      await throws(tx, 'an employee cannot add employees', () => createEmployee(tx, emp, { newLogin: { name: 'HR Test No', email: 'hr-test-no2@test.invalid' }, profile: profile('HRT021') }), /Forbidden/)
      await throws(tx, 'an employee cannot switch anyone off', () => setEmployeeActive(tx, emp, e1.userId, false), /Forbidden/)

      // ---- HR gives a new employee any staff role (never super admin), and works in every branch it is shared with --
      await as(tx, hrA)
      const rolesOf = async (id: string) => (await tx.execute<{ r: string[] }>(sql`select array(select role::text from user_roles where user_id = ${id} order by 1) as r`)).rows[0].r.join()
      const cr = await createEmployee(tx, hrA, { newLogin: { name: 'HR Test Cora', email: 'hr-test-cora@test.invalid' }, profile: profile('HRT030'), roles: ['counselor', 'trainer'] })
      const crProfile = (await tx.execute<{ emp_code: string; branch_id: string }>(sql`select emp_code, branch_id from hr_employees where user_id = ${cr.userId}`)).rows[0]
      check('HR adds an employee as counselor + trainer (the roles picked, with the HR profile in HR’s branch)', (await rolesOf(cr.userId)) === 'counselor,trainer' && crProfile?.emp_code === 'HRT030' && crProfile.branch_id === a.id && cr.login?.roles.join() === 'counselor,trainer')
      const bm = await createEmployee(tx, hrA, { newLogin: { name: 'HR Test Bram', email: 'hr-test-bram@test.invalid' }, profile: profile('HRT031'), roles: ['branch_manager'] })
      check('HR adds a branch manager too', (await rolesOf(bm.userId)) === 'branch_manager')
      await throws(tx, 'HR cannot make a super admin', () => createEmployee(tx, hrA, { newLogin: { name: 'HR Test Sup', email: 'hr-test-sup@test.invalid' }, profile: profile('HRT032'), roles: ['super_admin'] }), /super admin/i)
      await throws(tx, 'HR cannot make a super admin hidden among other roles', () => createEmployee(tx, hrA, { newLogin: { name: 'HR Test Sup2', email: 'hr-test-sup2@test.invalid' }, profile: profile('HRT033'), roles: ['counselor', 'super_admin'] }), /super admin/i)
      await throws(tx, 'HR cannot make a student login here', () => createEmployee(tx, hrA, { newLogin: { name: 'HR Test Stu', email: 'hr-test-stu@test.invalid' }, profile: profile('HRT034'), roles: ['student'] }), /cannot give/i)
      const hrNoRoles: Actor = { ...hrA, perms: DEFAULT_ROLES.find((r) => r.key === 'hr')!.perms.filter((x) => x !== 'staff:roles') }
      await throws(tx, 'HR without “Any role for new employees” gives only Employee', () => createEmployee(tx, hrNoRoles, { newLogin: { name: 'HR Test Nor', email: 'hr-test-nor@test.invalid' }, profile: profile('HRT035'), roles: ['counselor'] }), /Any role for new employees/)
      const plain = await createEmployee(tx, hrNoRoles, { newLogin: { name: 'HR Test Pla', email: 'hr-test-pla@test.invalid' }, profile: profile('HRT036') })
      check('…and without roles picked, Employee as before', (await rolesOf(plain.userId)) === 'employee')
      // head office shares HR A with branch B: full access there (HR is branch-wide), so B's employees and adding them work
      const sup: Actor = { userId: hrA.userId, role: 'super_admin', branchId: null }
      await as(tx, sup)
      const shared = await shareStaff(tx, sup, b.id, hrA.userId)
      check('HR shared with another branch gets full access there (not own work only)', shared.access === 'full', shared.access)
      const hrAinB: Actor = { ...hrA, branchId: b.id, ownOnly: false }
      await as(tx, hrAinB)
      const inB = await createEmployee(tx, hrAinB, { newLogin: { name: 'HR Test Bina', email: 'hr-test-bina@test.invalid' }, profile: profile('HRB030'), roles: ['accountant'] })
      const listB = await listEmployees(tx, hrAinB)
      check('working in branch B, HR adds there and sees B’s employees (only B’s)', inB.branchId === b.id && listB.some((e) => e.userId === inB.userId) && listB.every((e) => e.branchId === b.id), `${listB.length} in B`)

      // ---- special shifts ---------------------------------------------------------------------------------------
      await as(tx, hrA)
      const n = await setShiftDays(tx, hrA, { userId: e1.userId, from: '2099-01-05', to: '2099-01-07', start: '10:00', end: '14:00' })
      const sd = await listShiftDays(tx, hrA, e1.userId, '2099-01-01')
      check('a special shift is set on every day of the range', n === 3 && sd.length === 3 && sd[0].shiftStart === '10:00')
      await setShiftDays(tx, hrA, { userId: e1.userId, from: '2099-01-06', to: '2099-01-06', reset: true })
      check('and reset on one day', (await listShiftDays(tx, hrA, e1.userId, '2099-01-01')).length === 2)

      // ---- readers ----------------------------------------------------------------------------------------------
      await asSystem(tx)
      const reg = await registerReader(tx, 'HR Test <Gate>\n', '10.0.0.9')
      if (reg === 'too_many') throw new Error('too many pending readers')
      check('a reader signs up: id and a 64-hex secret, name cleaned', /^[a-f0-9]{64}$/.test(reg.secret))
      check('a pending reader’s taps are refused', (await readerTap(tx, reg.secret, 'A1B2C3D4', null)).body.result === 'NOT_APPROVED')
      check('ping says not approved', (await readerPing(tx, reg.secret, null)).body.result === 'NOT_APPROVED')
      const unknownSecret = await readerTap(tx, 'f'.repeat(64), 'A1B2C3D4', null)
      check('an unknown secret is told to sign up again (401)', unknownSecret.status === 401 && unknownSecret.body.register === true)
      check('a malformed secret too', (await readerTap(tx, "x' or 1=1", 'A1B2C3D4', null)).status === 401)

      await as(tx, hrB)
      check('a pending reader is listed for every branch’s HR', (await listReaders(tx, hrB)).some((r) => r.id === reg.id))
      await as(tx, hrA)
      const pend = (await listReaders(tx, hrA)).find((r) => r.id === reg.id)
      check('HR A sees it as Pending with the cleaned name', pend?.status === 'pending' && pend.name === 'HR Test Gate')
      await approveReader(tx, hrA, reg.id)
      await as(tx, hrB)
      check('once approved for branch A, branch B no longer sees it', !(await listReaders(tx, hrB)).some((r) => r.id === reg.id))

      await asSystem(tx)
      const t1 = await readerTap(tx, reg.secret, 'a1:b2:c3:d4', null)
      check('first tap: IN, with the first name and the server’s time', t1.body.result === 'IN' && t1.body.name === 'HR' && /^\d\d:\d\d:\d\d$/.test(t1.body.time ?? ''), JSON.stringify(t1.body))
      check('a second tap within a minute is ignored (TOO_SOON)', (await readerTap(tx, reg.secret, 'A1B2C3D4', null)).body.result === 'TOO_SOON')
      // move the check-in back two hours so the next tap counts
      await tx.execute(sql`update hr_attendance set check_in = to_char((check_in::time - interval '2 hours'), 'HH24:MI:SS') where user_id = ${e1.userId}`)
      check('the next tap: OUT', (await readerTap(tx, reg.secret, 'A1B2C3D4', null)).body.result === 'OUT')
      await tx.execute(sql`update hr_attendance set check_out = to_char((check_out::time - interval '1 hour'), 'HH24:MI:SS') where user_id = ${e1.userId}`)
      check('and after that: DONE', (await readerTap(tx, reg.secret, 'A1B2C3D4', null)).body.result === 'DONE')
      const att = await tx.select().from(hrAttendance).where(sql`${hrAttendance.userId} = ${e1.userId}`)
      check('one attendance row, marked as from the reader', att.length === 1 && att[0].inSource === 'reader' && att[0].inReaderId === reg.id)
      check('a bad card number is refused', (await readerTap(tx, reg.secret, 'zz', null)).body.result === 'BAD_CARD')
      const u = await readerTap(tx, reg.secret, 'DEADBEEF', null)
      const uc = await tx.select().from(hrUnknownCards).where(sql`${hrUnknownCards.cardUid} = 'DEADBEEF'`)
      check('an unknown card is recorded for the reader’s branch', u.body.result === 'UNKNOWN' && uc[0]?.branchId === a.id && uc[0]?.readerName === 'HR Test Gate')

      await as(tx, hrB)
      check('branch B does not see branch A’s unknown card', !(await listUnknownCards(tx, hrB)).some((c) => c.cardUid === 'DEADBEEF'))
      await as(tx, hrA)
      check('branch A does', (await listUnknownCards(tx, hrA)).some((c) => c.cardUid === 'DEADBEEF'))
      await assignCard(tx, hrA, e2.userId, 'deadbeef')
      check('giving the card to an employee clears it from the waiting list', !(await listUnknownCards(tx, hrA)).some((c) => c.cardUid === 'DEADBEEF') && (await listEmployees(tx, hrA)).find((x) => x.userId === e2.userId)?.cardUid === 'DEADBEEF')
      await asSystem(tx)
      check('the card now checks that employee in', (await readerTap(tx, reg.secret, 'DEADBEEF', null)).body.result === 'IN')
      await readerTap(tx, reg.secret, 'CAFE0001', null)
      await as(tx, hrA)
      await dismissUnknownCard(tx, hrA, 'cafe0001')
      check('an unknown card can be dismissed', !(await listUnknownCards(tx, hrA)).some((c) => c.cardUid === 'CAFE0001'))

      await setEmployeeActive(tx, hrA, e1.userId, false)
      await asSystem(tx)
      check('a switched-off employee’s card is refused (INACTIVE)', (await readerTap(tx, reg.secret, 'A1B2C3D4', null)).body.result === 'INACTIVE')

      await as(tx, hrA)
      await revokeReader(tx, hrA, reg.id)
      await asSystem(tx)
      check('a revoked reader’s taps are refused', (await readerTap(tx, reg.secret, 'DEADBEEF', null)).body.result === 'NOT_APPROVED')
      await as(tx, hrA)
      await removeReader(tx, hrA, reg.id)
      await asSystem(tx)
      check('a removed reader is told to sign up again', (await readerPing(tx, reg.secret, null)).body.register === true)

      await as(tx, counselor)
      await throws(tx, 'someone without “Card readers” cannot list readers', () => listReaders(tx, counselor), /Forbidden/)

      // ---- leavers: a last working day that has passed switches the login off ------------------------------------
      await tx.execute(sql`reset role`)
      await tx.execute(sql`update hr_employees set exit_date = (now() at time zone 'Asia/Kolkata')::date - 1 where user_id = ${e1.userId}`)
      await tx.execute(sql`update hr_employees set exit_date = (now() at time zone 'Asia/Kolkata')::date + 5 where user_id = ${e2.userId}`)
      await asSystem(tx)
      const off = await switchOffLeavers(tx)
      await tx.execute(sql`reset role`)
      const st = (await tx.execute<{ id: string; is_active: boolean }>(sql`select id, is_active from users where id in (${e1.userId}, ${e2.userId})`)).rows
      check('the daily job switches off a login whose last working day has passed', off.switchedOff >= 1 && st.find((x) => x.id === e1.userId)?.is_active === false)
      check('…but not one leaving in the future', st.find((x) => x.id === e2.userId)?.is_active === true)

      throw new Rollback()
    })
  } catch (e) { if (!(e instanceof Rollback)) { console.error(e); failed++ } }
  await pool.end()
  console.log(failed ? `\n${failed} FAILED` : '\nall checks passed (rolled back)')
  process.exitCode = failed ? 1 : 0
}
main()
