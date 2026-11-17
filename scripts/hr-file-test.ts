// The employee file against the real (local dev) DB, in ONE rolled-back transaction: personal details and documents
// are seen only by the person and by "See personal details" (staff:pii) of their branch (RLS too); the audit log never
// holds the values; an exit date takes the person out of attendance after that day; birthdays and work anniversaries
// show to the branch with names and the day only.
import { and, eq, sql } from 'drizzle-orm'
import { db, pool } from '../lib/db/client'
import { auditLogs, branches, hrEmployeePersonal, hrEmployees, users } from '../lib/db/schema'
import { applyTenant, type Actor, type Tx } from '../lib/db/withTenant'
import { todayIST } from '../lib/ist'
import { employeeMonth } from '../modules/hr/attendance'
import { updateEmployee } from '../modules/hr/employees'
import { celebrations, deleteEmployeeFile, employeeFile, getEmployeeFile, savePersonal, uploadEmployeeFile } from '../modules/hr/file'

if (!/127\.0\.0\.1:5544/.test(process.env.DATABASE_URL ?? '')) throw new Error('Refusing to run: DATABASE_URL is not the local dev database (127.0.0.1:5544)')
process.env.MESSAGES = 'off'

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

async function main() {
  const today = todayIST()
  try {
    await db.transaction(async (tx) => {
      const [a] = await tx.insert(branches).values({ code: 'HFA', name: 'HR Test File A' }).returning()
      const [b] = await tx.insert(branches).values({ code: 'HFB', name: 'HR Test File B' }).returning()
      const mk = async (branchId: string | null, email: string, name = email) => (await tx.insert(users).values({ branchId, name, email, passwordHash: 'x' }).returning())[0]
      const hrU = await mk(a.id, 'hrf-hr@test.invalid', 'HR Test Officer')
      const hr: Actor = { userId: hrU.id, role: 'hr', branchId: a.id }
      const trainer: Actor = { userId: (await mk(a.id, 'hrf-tr@test.invalid')).id, role: 'trainer', branchId: a.id }
      const mgrB: Actor = { userId: (await mk(b.id, 'hrf-mgrb@test.invalid')).id, role: 'branch_manager', branchId: b.id }
      const u1 = await mk(a.id, 'hrf-e1@test.invalid', 'HR Test Asha'), u2 = await mk(a.id, 'hrf-e2@test.invalid', 'HR Test Bala')
      const e1: Actor = { userId: u1.id, role: 'employee', branchId: a.id }
      const e2: Actor = { userId: u2.id, role: 'employee', branchId: a.id }
      await tx.insert(hrEmployees).values([
        { userId: u1.id, branchId: a.id, empCode: 'HRF001', joiningDate: '2024-01-01' },
        { userId: u2.id, branchId: a.id, empCode: 'HRF002', joiningDate: `${Number(today.slice(0, 4)) - 2}${today.slice(4)}` },
        { userId: hrU.id, branchId: a.id, empCode: 'HRF003' },
      ])

      // ---- personal details --------------------------------------------------------------------------------------
      await as(tx, hr)
      await savePersonal(tx, hr, u1.id, { dateOfBirth: `1995${today.slice(4)}`, gender: 'female', bloodGroup: 'B+', address: 'HR Test Street 7', emergencyName: 'HR Test Mother', emergencyPhone: '98765 43210' })
      const mine = await employeeFile(tx, hr, u1.id)
      check('HR with "See personal details" saves and sees them', mine.personal.bloodGroup === 'B+' && mine.personal.address === 'HR Test Street 7')
      const [log] = await tx.select().from(auditLogs).where(and(eq(auditLogs.entity, 'hr_employee_personal'), eq(auditLogs.entityId, u1.id)))
      check('the audit log names the fields, never the values', !!log && !JSON.stringify(log.after).includes('HR Test Street') && JSON.stringify(log.after).includes('address'))
      await throws(tx, 'a date of birth in the future is refused', () => savePersonal(tx, hr, u1.id, { dateOfBirth: '2999-01-01' }), /future/)
      await throws(tx, 'a blood group must be a real one', () => savePersonal(tx, hr, u1.id, { bloodGroup: 'Z+' as never }), /Invalid|option|enum/i)

      await as(tx, e1)
      check('the person sees their own file', (await employeeFile(tx, e1, u1.id)).personal.emergencyName === 'HR Test Mother')
      await throws(tx, 'the person cannot change it (HR keeps it)', () => savePersonal(tx, e1, u1.id, { address: 'changed' }), /Forbidden/)
      await as(tx, e2)
      await throws(tx, 'a colleague cannot open it', () => employeeFile(tx, e2, u1.id), /Forbidden/)
      check('…nor read it from the database (RLS)', (await tx.select().from(hrEmployeePersonal)).length === 0)
      await as(tx, trainer)
      await throws(tx, 'staff without "See personal details" cannot open it', () => employeeFile(tx, trainer, u1.id), /Forbidden/)
      check('…nor read it from the database (RLS)', (await tx.select().from(hrEmployeePersonal)).length === 0)
      await as(tx, mgrB)
      check('another branch’s manager reads none of it (RLS)', (await tx.select().from(hrEmployeePersonal)).length === 0)
      await throws(tx, 'another branch cannot save it', () => savePersonal(tx, mgrB, u1.id, { address: 'x' }), /not found/i)

      // ---- documents ---------------------------------------------------------------------------------------------------
      await as(tx, hr)
      const pdf = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(200, 32), Buffer.from('\n%%EOF')])
      const doc = await uploadEmployeeFile(tx, hr, { userId: u1.id, label: 'Offer letter', fileName: 'offer.pdf', bytes: pdf })
      check('HR adds a document', !!doc.id && (await employeeFile(tx, hr, u1.id)).files.length === 1)
      await throws(tx, 'only PDFs and pictures', () => uploadEmployeeFile(tx, hr, { userId: u1.id, label: 'Script', fileName: 'x.exe', bytes: Buffer.from('MZ not a document at all') }), /PDF or a picture/)
      await throws(tx, 'a document needs a label', () => uploadEmployeeFile(tx, hr, { userId: u1.id, label: ' ', fileName: 'a.pdf', bytes: pdf }), /what the document is/)
      await as(tx, e1)
      check('the person opens their own document', !!(await getEmployeeFile(tx, e1, doc.id)))
      await as(tx, e2)
      check('a colleague gets "not found"', (await getEmployeeFile(tx, e2, doc.id)) === null)
      await throws(tx, 'a colleague cannot delete it', () => deleteEmployeeFile(tx, e2, doc.id), /Forbidden/)
      await as(tx, mgrB)
      check('another branch gets "not found"', (await getEmployeeFile(tx, mgrB, doc.id)) === null)
      await as(tx, hr)
      await deleteEmployeeFile(tx, hr, doc.id)
      check('HR removes it', (await employeeFile(tx, hr, u1.id)).files.length === 0)

      // ---- exit date ---------------------------------------------------------------------------------------------------
      const ym = today.slice(0, 7)
      const first = `${ym}-01`
      await updateEmployee(tx, hr, u2.id, { empCode: 'HRF002', shiftStart: '09:00', shiftEnd: '18:00', joiningDate: '2020-01-01', exitDate: first, exitReason: 'Resigned' })
      const month = await employeeMonth(tx, hr, u2.id, ym)
      const after = month.rows.filter((r) => r.day > first && r.day <= today)
      check('after the last working day, no day counts (not even absent)', after.length === 0 || after.every((r) => r.info.type === ''), after.map((r) => r.info.type).join(','))
      await throws(tx, 'the last working day cannot be before joining', () => updateEmployee(tx, hr, u1.id, { empCode: 'HRF001', shiftStart: '09:00', shiftEnd: '18:00', joiningDate: '2024-01-01', exitDate: '2023-01-01' }), /before the joining/)

      // ---- birthdays and work anniversaries -------------------------------------------------------------------------
      await updateEmployee(tx, hr, u2.id, { empCode: 'HRF002', shiftStart: '09:00', shiftEnd: '18:00', joiningDate: `${Number(today.slice(0, 4)) - 2}${today.slice(4)}`, exitDate: null })
      await as(tx, e2)
      const week = await celebrations(tx, e2, today, today)
      check('a colleague’s birthday today shows to the branch (name and day only)', week.some((c) => c.userId === u1.id && c.kind === 'birthday' && c.day === today) && !('dateOfBirth' in (week[0] ?? {})))
      check('a work anniversary (2 years) shows too', week.some((c) => c.userId === u2.id && c.kind === 'anniversary'))
      await as(tx, mgrB)
      check('another branch sees none of them', (await celebrations(tx, mgrB, today, today)).length === 0)
      const other = await tx.execute(sql`select * from hr_celebrations(${a.id}::uuid, ${today}::date, ${today}::date)`)
      check('…even asking for the branch by id', other.rows.length === 0)

      throw new Rollback()
    })
  } catch (e) {
    if (!(e instanceof Rollback)) { console.error(e); failed++ }
  }
  await pool.end()
  console.log(failed ? `\n${failed} FAILED` : '\nall checks passed (rolled back)')
  process.exitCode = failed ? 1 : 0
}
main()
