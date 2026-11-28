// Staff attendance and the kiosk against the real (local dev) DB, in ONE rolled-back transaction: kiosk taps in / out,
// who may change recorded times (head office, with a remark), marking a leave day present (remark, shortens the leave),
// weekly off and holidays never absent, an employee sees only their own days, another branch sees nothing.
import { and, eq, sql } from 'drizzle-orm'
import { db, pool } from '../lib/db/client'
import { branches, hrAttendance, hrEmployees, hrLeaves, users } from '../lib/db/schema'
import { applyTenant, type Actor, type Tx } from '../lib/db/withTenant'
import { addHoliday, attendanceReport, deleteDay, editTimes, employeeMonth, kioskTap, manualTap, markPresent, saveRules } from '../modules/hr/attendance'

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
const owner = (tx: Tx) => tx.execute(sql`reset role`)

// a past week with no surprises: Sunday 8 Nov 2026 … Saturday 14 Nov 2026
const SUN = '2026-11-08', MON = '2026-11-09', TUE = '2026-11-10', WED = '2026-11-11', THU = '2026-11-12', FRI = '2026-11-13'

async function main() {
  try {
    await db.transaction(async (tx) => {
      const [a] = await tx.insert(branches).values({ code: 'HTA', name: 'HR Test A' }).returning()
      const [b] = await tx.insert(branches).values({ code: 'HTB', name: 'HR Test B' }).returning()
      const mk = async (branchId: string | null, email: string, name = email) => (await tx.insert(users).values({ branchId, name, email, passwordHash: 'x' }).returning())[0]
      const head: Actor = { userId: (await mk(null, 'hrt-head@test.invalid')).id, role: 'super_admin', branchId: null }
      const hr: Actor = { userId: (await mk(a.id, 'hrt-hr@test.invalid')).id, role: 'hr', branchId: a.id }
      const kiosk: Actor = { userId: (await mk(a.id, 'hrt-kiosk@test.invalid')).id, role: 'attendance_kiosk', branchId: a.id }
      const mgrB: Actor = { userId: (await mk(b.id, 'hrt-mgrb@test.invalid')).id, role: 'branch_manager', branchId: b.id }
      const u1 = await mk(a.id, 'hrt-e1@test.invalid', 'HR Test One'), u2 = await mk(a.id, 'hrt-e2@test.invalid', 'HR Test Two')
      const e1: Actor = { userId: u1.id, role: 'employee', branchId: a.id }
      await tx.insert(hrEmployees).values([
        { userId: u1.id, branchId: a.id, empCode: 'HRT001', cardUid: 'AB12CD34', shiftStart: '09:00', shiftEnd: '18:00', joiningDate: '2026-01-01' },
        { userId: u2.id, branchId: a.id, empCode: 'HRT002', shiftStart: '09:00', shiftEnd: '18:00', joiningDate: '2026-01-01' },
      ])

      // ---- kiosk -----------------------------------------------------------------------------------------------
      await as(tx, kiosk)
      const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(500)])
      // typed at the kiosk: a card only (a USB card reader types it); a code goes through the face scan (hr-face-test)
      const code = await kioskTap(tx, kiosk, { who: 'hrt001', photo: jpeg, mime: 'image/jpeg', lat: 30.9, lng: 75.85 })
      check('kiosk: a code typed is sent to the face scan (Check in / Check out)', !code.ok && /Check in or Check out/.test(code.message), JSON.stringify(code))
      const t1 = await kioskTap(tx, kiosk, { who: 'ab:12:CD:34', photo: jpeg, mime: 'image/jpeg', lat: 30.9, lng: 75.85 })
      check('kiosk: the card (any case) checks the employee in, with the place', t1.ok && t1.result === 'IN' && t1.name === 'HR Test One', JSON.stringify(t1))
      const t2 = await kioskTap(tx, kiosk, { who: 'AB:12:cd:34', photo: null, mime: null, lat: null, lng: null })
      check('kiosk: a second tap within a minute (the card) changes nothing', t2.ok && t2.result === 'TOO_SOON', JSON.stringify(t2))
      const miss = await kioskTap(tx, kiosk, { who: 'NOPE999', photo: null, mime: null, lat: null, lng: null })
      check('kiosk: an unknown code gets a calm message and no data', !miss.ok && /not found/i.test(miss.message))
      await owner(tx)
      const [today1] = await tx.select().from(hrAttendance).where(eq(hrAttendance.userId, u1.id))
      check('kiosk record: source kiosk, the location kept and no picture (the tablet keeps the location only)', today1?.inSource === 'kiosk' && today1.inLat === 30.9 && !today1.inPhotoId)
      await tx.update(hrAttendance).set({ checkIn: '00:00:01' }).where(eq(hrAttendance.id, today1.id)) // as if an hour ago
      await as(tx, kiosk)
      const t3 = await kioskTap(tx, kiosk, { who: 'AB12CD34', photo: null, mime: null, lat: null, lng: null })
      check('kiosk: the next card tap checks out', t3.ok && t3.result === 'OUT', JSON.stringify(t3))
      await throws(tx, 'kiosk cannot change recorded times', () => editTimes(tx, kiosk, { userId: u1.id, day: MON, checkIn: '09:00', reason: 'test' }), /Forbidden/)

      // ---- edit times: HR with a reason (shown), head office without one (not shown) ------------------------------
      await as(tx, hr)
      await throws(tx, 'HR must give a reason to edit times', () => editTimes(tx, hr, { userId: u1.id, day: MON, checkIn: '09:00', reason: ' ' }), /remark|reason|why/i)
      await editTimes(tx, hr, { userId: u1.id, day: MON, checkIn: '09:05', checkOut: '18:00', reason: 'card reader was off' })
      const [h0] = await tx.select().from(hrAttendance).where(and(eq(hrAttendance.userId, u1.id), eq(hrAttendance.day, MON)))
      const hrRow = (await attendanceReport(tx, hr, { from: MON, to: MON, userId: u1.id })).rows.find((r) => r.day === MON)
      check('HR edits times with a reason: shown as edited by them', h0?.checkIn === '09:05:00' && h0.inSource === 'edit' && h0.editReason === 'card reader was off' && !!hrRow?.editedByName)
      await as(tx, head)
      await editTimes(tx, head, { userId: u1.id, day: MON, checkIn: '09:10', checkOut: '18:00', reason: ' ' })
      const [m0] = await tx.select().from(hrAttendance).where(and(eq(hrAttendance.userId, u1.id), eq(hrAttendance.day, MON)))
      check('head office edits times without a remark, leaving no mark of its own (HR’s earlier note stays)', m0?.checkIn === '09:10:00' && m0.editReason === 'card reader was off' && m0.editedBy !== head.userId)
      await throws(tx, 'no check-out without a check-in', () => editTimes(tx, head, { userId: u1.id, day: MON, checkOut: '18:00', reason: 'reader off' }), /check-in/)
      await tx.execute(sql`reset role`)
      await tx.execute(sql`update hr_attendance set in_source = 'reader', edited_by = null, edit_reason = null where user_id = ${u1.id} and day = ${MON}`)
      await as(tx, head)
      await editTimes(tx, head, { userId: u1.id, day: MON, checkIn: '09:20', checkOut: '18:00', reason: 'Reader was off' })
      const [mon] = await tx.select().from(hrAttendance).where(and(eq(hrAttendance.userId, u1.id), eq(hrAttendance.day, MON)))
      check('head office sets the times: nothing on the day shows it (source and notes as they were)', mon?.checkIn === '09:20:00' && mon.inSource === 'reader' && mon.editReason === null && mon.editedBy === null)
      await editTimes(tx, head, { userId: u1.id, day: MON, checkIn: '', checkOut: '', reason: 'Wrong day' })
      const [mon2] = await tx.select().from(hrAttendance).where(and(eq(hrAttendance.userId, u1.id), eq(hrAttendance.day, MON)))
      check('clearing both times keeps the row, empty', !!mon2 && mon2.checkIn === null && mon2.checkOut === null)
      await as(tx, hr)
      await throws(tx, 'HR cannot delete a day', () => deleteDay(tx, hr, { userId: u1.id, day: MON }), /Forbidden/)
      await as(tx, head)
      await deleteDay(tx, head, { userId: u1.id, day: MON })
      const gone = await tx.select().from(hrAttendance).where(and(eq(hrAttendance.userId, u1.id), eq(hrAttendance.day, MON)))
      check('head office deletes a day’s record', gone.length === 0)
      await editTimes(tx, head, { userId: u1.id, day: MON, checkIn: '09:20', checkOut: '18:00', reason: 'Reader was off' })

      // ---- rules, holidays, weekly off -----------------------------------------------------------------------------
      await as(tx, hr)
      await saveRules(tx, hr, { branchId: b.id, weeklyOff: [0], paidLeavesYear: 15 }) // a branch can only set its own: b is ignored
      await addHoliday(tx, hr, { branchId: null, day: THU, name: 'HR Test Holiday', everyBranch: true })
      await as(tx, head)
      const all = await attendanceReport(tx, head, { from: SUN, to: FRI, branchId: a.id })
      const day = (uid: string, d: string) => all.rows.find((r) => r.userId === uid && r.day === d)
      check('Sunday (weekly off) is never absent', day(u2.id, SUN)?.info.type === 'Weekly Off', day(u2.id, SUN)?.info.type)
      check('a holiday is never absent (and HR’s “every branch” became its own branch’s)', day(u2.id, THU)?.info.type === 'Holiday' && all.rules?.holidays.some((h) => h.day === THU && !h.everyBranch) === true)
      check('a working day without a tap is Absent', day(u2.id, FRI)?.info.type === 'Absent')
      check('late arrival is deducted (09:20 against a 09:00 shift)', day(u1.id, MON)?.info.deductionMins === 20 && day(u1.id, MON)?.info.type === 'Full Day', JSON.stringify(day(u1.id, MON)?.info))
      check('branch rules saved for the HR’s own branch', all.rules?.paidLeavesYear === 15)

      // ---- mark present: remark, and a covering leave is shortened ---------------------------------------------------
      await owner(tx)
      const [lv] = await tx.insert(hrLeaves).values({ userId: u2.id, branchId: a.id, fromDay: MON, toDay: WED, kind: 'paid', leaveTypeId: sql`(select id from hr_leave_types where branch_id is null and key = 'casual')` as unknown as string, days: 3, reason: 'Family function', status: 'approved', appliedBy: u2.id }).returning()
      await as(tx, hr)
      const before = await attendanceReport(tx, hr, { from: TUE, to: TUE })
      check('a day on approved leave shows as Paid Leave', before.rows.find((r) => r.userId === u2.id)?.info.type === 'Paid Leave')
      await throws(tx, 'marking present needs a remark', () => markPresent(tx, hr, { userId: u2.id, day: TUE, reason: 'x' }), /remark/)
      const mp = await markPresent(tx, hr, { userId: u2.id, day: TUE, reason: 'Came in for the audit' })
      const leaves = await tx.select().from(hrLeaves).where(eq(hrLeaves.userId, u2.id)).orderBy(hrLeaves.fromDay)
      check('marking a leave day present splits the leave around it (1 + 1 days)', mp.leaveChanged && leaves.length === 2 && leaves[0].id === lv.id && String(leaves[0].toDay) === MON && Number(leaves[0].days) === 1 && String(leaves[1].fromDay) === WED && Number(leaves[1].days) === 1, JSON.stringify(leaves.map((l) => [l.fromDay, l.toDay, l.days, l.status])))
      const after = await attendanceReport(tx, hr, { from: TUE, to: TUE })
      const tue = after.rows.find((r) => r.userId === u2.id)
      check('the day now counts as Marked Present, with the reason', tue?.info.type === 'Marked Present' && tue.presentReason === 'Came in for the audit')
      await throws(tx, 'cannot mark a worked day present', () => markPresent(tx, hr, { userId: u1.id, day: MON, reason: 'again please' }), /check-in/)
      await markPresent(tx, hr, { userId: u2.id, day: TUE, reason: 'Entered by mistake', undo: true })
      const undone = await attendanceReport(tx, hr, { from: TUE, to: TUE })
      check('undo goes back to the records (the leave stays shortened: absent)', undone.rows.find((r) => r.userId === u2.id)?.info.type === 'Absent')
      await markPresent(tx, hr, { userId: u2.id, day: FRI, reason: 'On a client visit' })
      const fri = await attendanceReport(tx, hr, { from: FRI, to: FRI })
      check('an absent day can be marked present too', fri.rows.find((r) => r.userId === u2.id)?.info.type === 'Marked Present')
      const tap = await manualTap(tx, hr, u2.id)
      check('HR marks someone in by hand (source manual)', tap.result === 'IN')

      // ---- who sees what -------------------------------------------------------------------------------------------
      await as(tx, e1)
      const mine = await tx.select({ userId: hrAttendance.userId }).from(hrAttendance)
      check('an employee sees only their own days', mine.length > 0 && mine.every((r) => r.userId === u1.id))
      await throws(tx, 'an employee cannot open the Staff Attendance sheet', () => attendanceReport(tx, e1, {}), /Forbidden/)
      const own = await employeeMonth(tx, e1, u1.id, MON.slice(0, 7))
      check('…but sees their own month', own.rows.some((r) => r.day === MON && r.checkIn === '09:20:00'))
      await throws(tx, '…and not a colleague’s month', () => employeeMonth(tx, e1, u2.id, MON.slice(0, 7)), /Forbidden/)
      await as(tx, mgrB)
      const other = await attendanceReport(tx, mgrB, { from: SUN, to: FRI })
      const seen = await tx.select({ n: sql<number>`count(*)::int` }).from(hrAttendance).where(eq(hrAttendance.branchId, a.id))
      check('another branch sees none of it', other.employees.length === 0 && other.rows.length === 0 && seen[0].n === 0)
      await throws(tx, 'another branch cannot mark this branch’s employee', () => markPresent(tx, mgrB, { userId: u2.id, day: FRI, reason: 'not mine at all' }), /not found/i)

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
