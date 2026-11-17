// Attendance corrections and the monthly summary against the real (local dev) DB, in ONE rolled-back transaction:
// an employee asks for their own day only (not the future, one open request a day), cancels while it waits; HR with
// "Approve corrections" approves (times written, source edit) or turns down (with a note); nobody decides their own;
// another branch sees nothing; the monthly summary counts the days.
import { and, eq, sql } from 'drizzle-orm'
import { db, pool } from '../lib/db/client'
import { branches, hrAttendance, hrCorrections, hrEmployees, users } from '../lib/db/schema'
import { applyTenant, type Actor, type Tx } from '../lib/db/withTenant'
import { cancelCorrection, decideCorrection, listCorrections, monthlySummary, monthlySummarySheet, myCorrections, requestCorrection } from '../modules/hr/corrections'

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

// a past week: Monday 9 Nov 2026 … Friday 13 Nov 2026 (Sunday 8 Nov off)
const MON = '2026-11-09', TUE = '2026-11-10', WED = '2026-11-11'

async function main() {
  try {
    await db.transaction(async (tx) => {
      const [a] = await tx.insert(branches).values({ code: 'HTA', name: 'HR Test A' }).returning()
      const [b] = await tx.insert(branches).values({ code: 'HTB', name: 'HR Test B' }).returning()
      const mk = async (branchId: string | null, email: string, name = email) => (await tx.insert(users).values({ branchId, name, email, passwordHash: 'x' }).returning())[0]
      const hrU = await mk(a.id, 'hrc-hr@test.invalid', 'HR Test Officer')
      const hr: Actor = { userId: hrU.id, role: 'hr', branchId: a.id }
      const mgrB: Actor = { userId: (await mk(b.id, 'hrc-mgrb@test.invalid')).id, role: 'branch_manager', branchId: b.id }
      const u1 = await mk(a.id, 'hrc-e1@test.invalid', 'HR Test One'), u2 = await mk(a.id, 'hrc-e2@test.invalid', 'HR Test Two')
      const e1: Actor = { userId: u1.id, role: 'employee', branchId: a.id }
      const e2: Actor = { userId: u2.id, role: 'employee', branchId: a.id }
      await tx.insert(hrEmployees).values([
        { userId: u1.id, branchId: a.id, empCode: 'HRC001', shiftStart: '09:00', shiftEnd: '18:00', joiningDate: '2026-01-01' },
        { userId: u2.id, branchId: a.id, empCode: 'HRC002', shiftStart: '09:00', shiftEnd: '18:00', joiningDate: '2026-01-01' },
        { userId: hrU.id, branchId: a.id, empCode: 'HRC003', shiftStart: '09:00', shiftEnd: '18:00', joiningDate: '2026-01-01' },
      ])
      await tx.insert(hrAttendance).values({ userId: u1.id, branchId: a.id, day: TUE, checkIn: '09:40:00', inSource: 'reader' })

      // ---- asking --------------------------------------------------------------------------------------------------
      await as(tx, e1)
      const c1 = await requestCorrection(tx, e1, { day: MON, checkIn: '09:05', checkOut: '18:10', reason: 'Forgot my card' })
      check('an employee asks to correct a day of their own', !!c1.id)
      await throws(tx, 'one open request per day', () => requestCorrection(tx, e1, { day: MON, checkIn: '09:00', reason: 'again please' }), /already asked/)
      await throws(tx, 'not a day in the future', () => requestCorrection(tx, e1, { day: '2099-01-01', checkIn: '09:00', reason: 'future day' }), /not come/)
      await throws(tx, 'a reason is needed', () => requestCorrection(tx, e1, { day: WED, checkIn: '09:00', reason: 'x' }), /why/i)
      await throws(tx, 'at least one time is needed', () => requestCorrection(tx, e1, { day: WED, reason: 'no times at all' }), /check-in/)
      await throws(tx, 'the check-out comes after the check-in', () => requestCorrection(tx, e1, { day: WED, checkIn: '18:00', checkOut: '09:00', reason: 'swapped times' }), /after/)
      await throws(tx, 'nobody asks for someone else (RLS)', () => tx.insert(hrCorrections).values({ userId: u2.id, branchId: a.id, day: WED, checkIn: '09:00:00', reason: 'forged' }), /row-level security|policy/)
      const c2 = await requestCorrection(tx, e1, { day: TUE, checkOut: '18:30', reason: 'Reader was off when I left' })
      const c3 = await requestCorrection(tx, e1, { day: WED, checkIn: '09:00', reason: 'Wrong request' })
      await cancelCorrection(tx, e1, c3.id)
      check('a waiting request can be cancelled by its owner', (await myCorrections(tx, e1)).find((c) => c.id === c3.id)?.status === 'cancelled')
      await as(tx, e2)
      await throws(tx, 'nobody cancels someone else’s request', () => cancelCorrection(tx, e2, c1.id), /not found/)
      check('an employee sees only their own requests', (await myCorrections(tx, e2)).length === 0)
      await throws(tx, 'an employee cannot decide', () => decideCorrection(tx, e2, { id: c1.id, approve: true }), /Forbidden/)
      await throws(tx, 'an employee cannot list the branch’s requests', () => listCorrections(tx, e2), /Forbidden/)

      // ---- deciding ------------------------------------------------------------------------------------------------
      await as(tx, hr)
      check('HR sees the branch’s requests, waiting first', (await listCorrections(tx, hr)).filter((c) => c.status === 'pending').length === 2)
      await decideCorrection(tx, hr, { id: c1.id, approve: true })
      const [mon] = await tx.select().from(hrAttendance).where(and(eq(hrAttendance.userId, u1.id), eq(hrAttendance.day, MON)))
      check('approving writes the times asked for, marked edited, with the reason', mon?.checkIn === '09:05:00' && mon.checkOut === '18:10:00' && mon.inSource === 'edit' && /Correction approved: Forgot my card/.test(mon.editReason ?? ''))
      await decideCorrection(tx, hr, { id: c2.id, approve: true })
      const [tue] = await tx.select().from(hrAttendance).where(and(eq(hrAttendance.userId, u1.id), eq(hrAttendance.day, TUE)))
      check('a correction of the check-out only keeps the recorded check-in (and its source)', tue?.checkIn === '09:40:00' && tue.inSource === 'reader' && tue.checkOut === '18:30:00' && tue.outSource === 'edit')
      await throws(tx, 'a decided request cannot be decided again', () => decideCorrection(tx, hr, { id: c1.id, approve: false, note: 'changed my mind' }), /already/)
      await as(tx, e2)
      const c4 = await requestCorrection(tx, e2, { day: MON, checkIn: '08:00', reason: 'I came early' })
      await as(tx, hr)
      await throws(tx, 'turning down needs a note', () => decideCorrection(tx, hr, { id: c4.id, approve: false }), /why/i)
      await decideCorrection(tx, hr, { id: c4.id, approve: false, note: 'No one saw you' })
      check('turned down: nothing written', (await tx.select().from(hrAttendance).where(and(eq(hrAttendance.userId, u2.id), eq(hrAttendance.day, MON)))).length === 0)
      const c5 = await requestCorrection(tx, hr, { day: MON, checkIn: '09:00', reason: 'My own day' })
      await throws(tx, 'nobody decides their own', () => decideCorrection(tx, hr, { id: c5.id, approve: true }), /own/)

      // ---- other branch ----------------------------------------------------------------------------------------------
      await as(tx, mgrB)
      check('another branch sees none of these requests', (await listCorrections(tx, mgrB)).length === 0)
      await throws(tx, 'another branch cannot decide them', () => decideCorrection(tx, mgrB, { id: c5.id, approve: true }), /not found/)

      // ---- monthly summary -------------------------------------------------------------------------------------------
      await as(tx, hr)
      const s = await monthlySummary(tx, hr, { month: '2026-11' })
      const one = s.rows.find((r) => r.userId === u1.id)
      check('monthly summary: one row per employee', s.rows.length === 3 && !!one)
      check('…counting the corrected days and the approved corrections', !!one && one.present >= 2 && one.full >= 1 && one.corrections === 2, JSON.stringify(one))
      check('…absent working days, weekly off not absent', !!one && one.absent > 0 && one.off > 0)
      const sheet = await monthlySummarySheet(tx, hr, { month: '2026-11' })
      check('the summary downloads as a sheet', sheet.csv.includes('HRC001') && sheet.name === 'attendance-summary_2026-11.csv')
      await as(tx, e1)
      await throws(tx, 'an employee cannot open the summary', () => monthlySummary(tx, e1, {}), /Forbidden/)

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
