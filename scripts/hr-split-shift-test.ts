// A shift with free time in it (0180): 9 AM - 8 PM with 4 - 6 PM free = works 9-4 and 6-8 (9 hours). The day maths
// (days.ts) on its own, then the four taps through recordTap on the local dev database (rolled back).
import { sql } from 'drizzle-orm'
import { breakError, dayInfo, formatShift, shiftFor, shiftLength, timing, workedMins } from '../modules/hr/days'

let failed = 0
const check = (name: string, ok: boolean, info?: unknown) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  ${JSON.stringify(info)}`}`); if (!ok) failed++ }

const emp = { shiftStart: '09:00', shiftEnd: '20:00', breakStart: '16:00', breakEnd: '18:00' }
const sh = shiftFor(emp)
const base = { day: '2026-12-01', today: '2026-12-09', weeklyOff: [0] as number[] }

check('shift has its free time', sh.breakStart === '16:00' && sh.breakEnd === '18:00', sh)
check('shown as two parts', formatShift(sh) === '9:00 AM - 4:00 PM, 6:00 PM - 8:00 PM', formatShift(sh))
check('working length 9 h (11 h less 2 h free)', shiftLength(sh) === 540, shiftLength(sh))
check('free time outside the shift is refused', !!breakError('09:00', '16:00', '16:00', '18:00'))
check('free time inside is fine', breakError('09:00', '20:00', '16:00', '18:00') === null)
check('only one end of the free time is refused', !!breakError('09:00', '20:00', '16:00', ''))
check('no free time: shift as before', formatShift(shiftFor({ shiftStart: '09:00', shiftEnd: '18:00' })) === '9:00 AM - 6:00 PM')

// a perfect day: in 9, out 4, back 6, out 8
const perfect = { checkIn: '09:00:00', breakOut: '16:00:00', breakIn: '18:00:00', checkOut: '20:00:00' }
const d1 = dayInfo({ ...base, rec: perfect, shift: sh })
check('perfect day: Full Day, 9 h worked, nothing deducted', d1.type === 'Full Day' && d1.workedMins === 540 && d1.deductionMins === 0, d1)

// late back from the free time: back 6:30
const d2 = dayInfo({ ...base, rec: { ...perfect, breakIn: '18:30:00' }, shift: sh })
check('back 30 min late: 30 min deducted, 8.5 h worked', d2.timing.breakLateMins === 30 && d2.deductionMins === 30 && d2.workedMins === 510, d2)

// left for the free time early: out 3:40
const d3 = dayInfo({ ...base, rec: { ...perfect, breakOut: '15:40:00' }, shift: sh })
check('out for free time 20 min early: 20 min deducted', d3.timing.breakEarlyMins === 20 && d3.deductionMins === 20, d3)

// grace: back 5 min late with 10 min grace = on time
const d4 = dayInfo({ ...base, rec: { ...perfect, breakIn: '18:05:00' }, shift: sh, graceMins: 10 })
check('back 5 min late within the grace: nothing deducted', d4.deductionMins === 0, d4)

// out at 4 and never back (a day gone by): the day ended at 4 - 2 h of the evening missed
const d5 = dayInfo({ ...base, rec: { checkIn: '09:00:00', breakOut: '16:00:00', checkOut: null }, shift: sh })
check('out at 4, never back: 7 h worked, 2 h left early (not No Check-Out)', d5.type !== 'No Check-Out' && d5.workedMins === 420 && d5.timing.earlyLeaveMins === 120, d5)

// today, out for the free time now
const d6 = dayInfo({ ...base, day: '2026-12-09', rec: { checkIn: '09:00:00', breakOut: '16:00:00', checkOut: null }, shift: sh })
check('today, out for the free time: On Free Time', d6.type === 'On Free Time', d6)

// came in only for the evening: in 6 PM, out 8 PM: late = the 7 h of the first part, not 9 h
const d7 = dayInfo({ ...base, rec: { checkIn: '18:00:00', checkOut: '20:00:00' }, shift: sh })
check('in only at 6 PM: 7 h late (the free time not counted), 2 h worked', d7.timing.lateMins === 420 && d7.workedMins === 120, d7)

// left at 5 PM (in the free time) without the free-time taps: nothing of the evening worked = 2 h early, not 3
const t8 = timing({ checkIn: '09:00:00', checkOut: '17:00:00' }, sh)
check('checked out at 5 PM: left 2 h early (the free time not counted)', t8.earlyLeaveMins === 120, t8)

// worked through without tapping for the free time: the free time is still not counted as worked
check('no free-time taps, 9 to 8: 9 h worked', workedMins({ checkIn: '09:00:00', checkOut: '20:00:00' }, sh) === 540)
// came back without checking out for it: out counted from 4 PM
check('back at 6 with no out tap: 9 h worked', workedMins({ checkIn: '09:00:00', breakIn: '18:00:00', checkOut: '20:00:00' }, sh) === 540)

// a special day with no free time overrides the usual one
const sp = shiftFor(emp, { shiftStart: '10:00', shiftEnd: '14:00', breakStart: null, breakEnd: null })
check('special shift without free time: none that day', !sp.breakStart && formatShift(sp) === '10:00 AM - 2:00 PM', sp)

// ---- the four taps on the database (rolled back) ------------------------------------------------------------------
async function taps() {
  const { db } = await import('../lib/db/client')
  const { recordTap } = await import('../modules/hr/core')
  const { hrAttendance, hrEmployees } = await import('../lib/db/schema')
  const { eq, and } = await import('drizzle-orm')
  const ist = (hm: string) => new Date(`2026-12-01T${hm}:00+05:30`)
  class Rollback extends Error {}
  try {
    await db.transaction(async (tx) => {
      const [e] = await tx.select({ userId: hrEmployees.userId, branchId: hrEmployees.branchId }).from(hrEmployees).where(eq(hrEmployees.isActive, true)).limit(1)
      if (!e) { console.log('SKIP  no employee in the local database'); throw new Rollback() }
      await tx.update(hrEmployees).set({ shiftStart: '09:00', shiftEnd: '20:00', breakStart: '16:00', breakEnd: '18:00' }).where(eq(hrEmployees.userId, e.userId))
      await tx.execute(sql`delete from hr_shift_days where user_id = ${e.userId} and day = '2026-12-01'`)
      await tx.execute(sql`delete from hr_short_leaves where user_id = ${e.userId} and day = '2026-12-01'`)
      await tx.delete(hrAttendance).where(and(eq(hrAttendance.userId, e.userId), eq(hrAttendance.day, '2026-12-01')))
      const tap = (hm: string, expect?: 'in' | 'out') => recordTap(tx as never, { userId: e.userId, branchId: e.branchId, source: 'manual', at: ist(hm), expect })
      check('tap 9:00: IN', (await tap('09:00')).result === 'IN')
      check('"Check in" again at 12:00: already in', (await tap('12:00', 'in')).result === 'ALREADY_IN')
      check('tap 16:00: out for the free time', (await tap('16:00')).result === 'BREAK_OUT')
      check('"Check out" while out for it: ON_BREAK (nothing saved)', (await tap('17:00', 'out')).result === 'ON_BREAK')
      check('tap 18:02: back', (await tap('18:02')).result === 'BREAK_IN')
      check('tap 20:00: OUT', (await tap('20:00')).result === 'OUT')
      check('tap 20:30: DONE', (await tap('20:30')).result === 'DONE')
      const [r] = await tx.select().from(hrAttendance).where(and(eq(hrAttendance.userId, e.userId), eq(hrAttendance.day, '2026-12-01')))
      check('record: 09:00 / 16:00 / 18:02 / 20:00', r.checkIn === '09:00:00' && r.breakOut === '16:00:00' && r.breakIn === '18:02:00' && r.checkOut === '20:00:00', r)

      // a missed free-time out: in 9, the card at 18:05 = back (not the check-out), then out at 20:00
      await tx.delete(hrAttendance).where(and(eq(hrAttendance.userId, e.userId), eq(hrAttendance.day, '2026-12-01')))
      await tap('09:00')
      check('missed out tap: the card at 18:05 is "back"', (await tap('18:05')).result === 'BREAK_IN')
      check('…and 20:00 is the check-out', (await tap('20:00')).result === 'OUT')
      // "Check out" pressed at 19:00 after working through: the check-out
      await tx.delete(hrAttendance).where(and(eq(hrAttendance.userId, e.userId), eq(hrAttendance.day, '2026-12-01')))
      await tap('09:00')
      check('"Check out" at 19:00 with no free-time taps: OUT', (await tap('19:00', 'out')).result === 'OUT')
      // "Check in" at 18:00 with no out tap: back from the free time
      await tx.delete(hrAttendance).where(and(eq(hrAttendance.userId, e.userId), eq(hrAttendance.day, '2026-12-01')))
      await tap('09:00')
      check('"Check in" at 18:00 with no out tap: back', (await tap('18:00', 'in')).result === 'BREAK_IN')
      // a remark with each tap (0181): kept with the tap it was written for
      await tx.delete(hrAttendance).where(and(eq(hrAttendance.userId, e.userId), eq(hrAttendance.day, '2026-12-01')))
      const rtap = (hm: string, remark: string) => recordTap(tx as never, { userId: e.userId, branchId: e.branchId, source: 'phone', at: ist(hm), remark })
      await rtap('09:00', 'Travelling to Ludhiana'); await rtap('16:00', 'Lunch out'); await rtap('18:00', 'Back'); await rtap('20:00', 'Seminar done')
      const [rr] = await tx.select().from(hrAttendance).where(and(eq(hrAttendance.userId, e.userId), eq(hrAttendance.day, '2026-12-01')))
      check('remarks kept with each tap', rr.inRemark === 'Travelling to Ludhiana' && rr.breakOutRemark === 'Lunch out' && rr.breakInRemark === 'Back' && rr.outRemark === 'Seminar done', rr)
      // no free time: two taps as before
      await tx.update(hrEmployees).set({ shiftEnd: '18:00', breakStart: null, breakEnd: null }).where(eq(hrEmployees.userId, e.userId))
      await tx.delete(hrAttendance).where(and(eq(hrAttendance.userId, e.userId), eq(hrAttendance.day, '2026-12-01')))
      await tap('09:00')
      check('no free time: the 16:00 tap is the check-out', (await tap('16:00')).result === 'OUT')
      throw new Rollback()
    })
  } catch (err) { if (!(err instanceof Rollback)) throw err }
}

taps().then(() => { console.log(failed ? `\n${failed} FAILED` : '\nAll passed'); process.exit(failed ? 1 : 0) })
  .catch((e) => { console.error(e); process.exit(1) })
