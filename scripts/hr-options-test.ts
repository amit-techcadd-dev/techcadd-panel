// Employee options (migration 0144) against the local dev DB in ONE rolled-back transaction: the leave year runs April
// to March; paid leaves earned each month (carried on, back to zero in April); each type's own days a year and the days
// already used before being added; special leaves (days, or hours that excuse being late); attendance by card / face
// only; and an employee marked as a manager giving tasks to the whole branch.
// Run: npx dotenv -e .env.local -- tsx --conditions react-server scripts/hr-options-test.ts
import { sql } from 'drizzle-orm'
import { db, pool } from '../lib/db/client'
import { branches, hrAttendance, hrEmployees, hrLeaves, hrSettings, userRoles, users } from '../lib/db/schema'
import { applyTenant, type Actor, type Tx } from '../lib/db/withTenant'
import { todayIST } from '../lib/ist'
import { coreToday, kioskTap, resetAttendance } from '../modules/hr/attendance'
import { dayInfo, leaveYearLabel, leaveYearOf, monthsEarned, reportLateness } from '../modules/hr/days'
import { setHeadOffice, updateEmployee } from '../modules/hr/employees'
import { listUsers } from '../modules/users/service'
import { applyLeave, cancelSpecialLeave, employeeLeaveSetup, giveSpecialLeave, leaveBalances, saveEmployeeLeaveSetup } from '../modules/hr/leaves'
import { createTask, receiversFor, setTaskStatus } from '../modules/hr/tasks'
import { staffLeaderboards } from '../modules/hr/leaderboard'
import { myHr } from '../modules/hr/my'
import { saveLateRules } from '../modules/hr/payroll'
import { resetHrData } from '../modules/hr/reset'

if (!/127\.0\.0\.1:5544|localhost:5544/.test(process.env.DATABASE_URL ?? '')) throw new Error('Refusing to run: DATABASE_URL is not the local dev database (127.0.0.1:5544)')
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
  // ---- the leave year and months earned (no database)
  check('the leave year: March belongs to the year before, April starts a new one', leaveYearOf('2027-03-31') === 2026 && leaveYearOf('2027-04-01') === 2027 && leaveYearLabel(2026) === '2026-27')
  check('months earned: April = 1, March = 12', monthsEarned(2031, '2031-04-10') === 1 && monthsEarned(2031, '2032-03-31') === 12)
  check('…joined in July: counted from July', monthsEarned(2031, '2031-09-01', '2031-07-15') === 3 && monthsEarned(2031, '2031-06-30', '2031-07-15') === 0)
  // a special leave of 2 hours: a check-in 1h30 late is on time, and the other 30 minutes excuse leaving early
  const shift = { start: '09:00', end: '18:00' }
  const plain = dayInfo({ day: '2031-06-04', today: '2031-06-05', rec: { checkIn: '10:30:00', checkOut: '17:30:00' }, shift, weeklyOff: [0] })
  const excused = dayInfo({ day: '2031-06-04', today: '2031-06-05', rec: { checkIn: '10:30:00', checkOut: '17:30:00' }, shift, weeklyOff: [0], leave: { kind: 'paid', halfDay: false, hours: 2 } })
  check('2 hours of special leave: 90 min late becomes on time, leaving 30 min early is excused', plain.timing.lateMins === 90 && excused.timing.lateMins === 0 && excused.timing.earlyLeaveMins === 0 && excused.type === 'Full Day', `${excused.type} ${excused.timing.lateMins}/${excused.timing.earlyLeaveMins}`)
  const noShow = dayInfo({ day: '2031-06-04', today: '2031-06-05', rec: null, shift, weeklyOff: [0], leave: { kind: 'paid', halfDay: false, hours: 2 } })
  check('…an hours leave is not a day off: not coming in is still Absent', noShow.type === 'Absent', noShow.type)

  // short leave (0158): out at 1 pm, back at 2 pm - the hour away comes off the hours worked, still a Full Day
  const sl = (out: string, back: string | null, hours: number) => ({ out, back, hours })
  const full = { checkIn: '09:00:00', checkOut: '18:00:00' }
  const one = dayInfo({ day: '2031-06-04', today: '2031-06-05', rec: full, shift, weeklyOff: [0], leave: { kind: 'paid', halfDay: false, hours: 1 }, shortLeaves: [sl('13:00', '14:00', 1)] })
  check('short leave 1 pm to 2 pm: 8 h worked (9 h less the hour away), nothing deducted, Full Day', one.workedMins === 480 && one.awayMins === 60 && one.deductionMins === 0 && one.type === 'Full Day', JSON.stringify(one))
  const over = dayInfo({ day: '2031-06-04', today: '2031-06-05', rec: full, shift, weeklyOff: [0], leave: { kind: 'paid', halfDay: false, hours: 1 }, shortLeaves: [sl('13:00', '14:30', 1)] })
  check('…back at 2:30 with 1 hour: 90 min away, 30 min over is deducted', over.workedMins === 450 && over.overstayMins === 30 && over.deductionMins === 30, JSON.stringify(over))
  const usedUp = dayInfo({ day: '2031-06-04', today: '2031-06-05', rec: { checkIn: '09:30:00', checkOut: '18:00:00' }, shift, weeklyOff: [0], leave: { kind: 'paid', halfDay: false, hours: 1 }, shortLeaves: [sl('13:00', '14:00', 1)] })
  check('…the hour spent away does not also excuse coming 30 min late', usedUp.timing.lateMins === 30 && usedUp.deductionMins === 30, JSON.stringify(usedUp.timing))
  const spare = dayInfo({ day: '2031-06-04', today: '2031-06-05', rec: { checkIn: '09:30:00', checkOut: '18:00:00' }, shift, weeklyOff: [0], leave: { kind: 'paid', halfDay: false, hours: 2 }, shortLeaves: [sl('13:00', '14:00', 2)] })
  check('…2 hours chosen, 1 spent away: the other hour still excuses being late', spare.timing.lateMins === 0 && spare.deductionMins === 0, JSON.stringify(spare.timing))
  const noBack = dayInfo({ day: '2031-06-04', today: '2031-06-05', rec: { checkIn: '09:00:00', checkOut: '17:00:00' }, shift, weeklyOff: [0], leave: { kind: 'paid', halfDay: false, hours: 1 }, shortLeaves: [sl('16:00', null, 1)] })
  check('…not back, checked out at 5 pm: away until the check-out', noBack.awayMins === 60 && noBack.workedMins === 420, JSON.stringify(noBack))

  // the weekly report of the week Mon 2031-06-02 .. Sun 06-08 is due Mon 06-09 12:00 noon India time
  const wk = '2031-06-02'
  const before = reportLateness(wk, null, new Date('2031-06-09T11:59:00+05:30')), after = reportLateness(wk, null, new Date('2031-06-09T12:01:00+05:30'))
  check('weekly report: due on the 8th day by 12:00 noon; not overdue at 11:59', before.overdueDays === 0 && before.dueAt === new Date('2031-06-09T12:00:00+05:30').toISOString())
  check('…missing at 12:01: overdue 1 day; on Thursday: 4 days', after.overdueDays === 1 && reportLateness(wk, null, new Date('2031-06-12T13:00:00+05:30')).overdueDays === 4)
  check('…sent on time: not late; sent Monday 1 pm: late 1 day; Wednesday: 3 days (as its overdue count)', reportLateness(wk, '2031-06-09T06:00:00Z', new Date('2031-06-20')).lateDays === 0 && reportLateness(wk, '2031-06-09T07:30:00Z', new Date('2031-06-20')).lateDays === 1 && reportLateness(wk, '2031-06-11T08:00:00Z', new Date('2031-06-20')).lateDays === 3)

  try {
    await db.transaction(async (tx) => {
      const [a] = await tx.insert(branches).values({ code: 'HROA', name: 'HR Test Options A', status: 'active' }).returning()
      const mk = async (name: string, role: string, joined = '2030-01-01', card?: string) => {
        const [u] = await tx.insert(users).values({ branchId: a.id, name: `HR Opt ${name}`, email: `hr-opt-${name.toLowerCase()}@test.invalid`, passwordHash: 'x' }).returning()
        await tx.insert(userRoles).values({ userId: u.id, role })
        await tx.insert(hrEmployees).values({ userId: u.id, branchId: a.id, empCode: `HROP-${name.toUpperCase()}`, joiningDate: joined, cardUid: card ?? null })
          .onConflictDoUpdate({ target: hrEmployees.userId, set: { empCode: `HROP-${name.toUpperCase()}`, joiningDate: joined, cardUid: card ?? null } })
        return u
      }
      const uHr = await mk('Hr', 'hr'), uE = await mk('Emp', 'employee'), uF = await mk('Face', 'employee', '2030-01-01', 'C0FFEE01'), uC = await mk('Card', 'employee', '2030-01-01', 'C0FFEE02')
      const uK = (await tx.insert(users).values({ branchId: a.id, name: 'HR Opt Kiosk', email: 'hr-opt-kiosk@test.invalid', passwordHash: 'x' }).returning())[0]
      await tx.insert(hrSettings).values({ branchId: a.id, weeklyOff: [0], paidLeavesYear: 12 })
      const hr: Actor = { userId: uHr.id, role: 'hr', branchId: a.id }
      const emp: Actor = { userId: uE.id, role: 'employee', branchId: a.id }
      const kiosk: Actor = { userId: uK.id, role: 'attendance_kiosk', branchId: a.id }

      // ---- monthly paid leaves (leave year 2031-32, far from real data)
      await as(tx, hr)
      await throws(tx, 'an employee cannot set leaves up', async () => { await as(tx, emp); await saveEmployeeLeaveSetup(tx, emp, uE.id, { monthlyPaidLeaves: 5, types: [] }) }, /Forbidden/)
      await as(tx, hr)
      const setup = await employeeLeaveSetup(tx, hr, uE.id)
      const casual = setup.types.find((t) => t.key === 'casual')!, sick = setup.types.find((t) => t.key === 'sick')!
      check('the setup lists the paid types (no Special Leave) for this leave year', !!casual && !!sick && !setup.types.some((t) => t.key === 'special') && setup.year === leaveYearOf(todayIST()))
      await saveEmployeeLeaveSetup(tx, hr, uE.id, { monthlyPaidLeaves: 1, types: [] })
      await as(tx, emp)
      // June 2031: April, May, June earned = 3
      await applyLeave(tx, emp, { fromDay: '2031-06-02', toDay: '2031-06-03', kind: 'paid', reason: 'monthly test one' })
      await throws(tx, '1 a month: by June 3 are earned; 2 taken, 2 more are refused', () => applyLeave(tx, emp, { fromDay: '2031-06-04', toDay: '2031-06-05', kind: 'paid', reason: 'monthly test two' }), /Only 1 day of Casual Leave left in 2031-32 \(of 3\)/)
      const aug = await applyLeave(tx, emp, { fromDay: '2031-08-04', toDay: '2031-08-06', kind: 'paid', reason: 'monthly test three' })
      check('unused months carry on: by August 5 are earned, 2 used, so 3 more fit', aug.days === 3)
      await throws(tx, '…and nothing carries past 31 March: in April 2032 only 1 is earned', () => applyLeave(tx, emp, { fromDay: '2032-04-05', toDay: '2032-04-06', kind: 'paid', reason: 'new year test' }), /Only 1 day of Casual Leave left in 2032-33 \(of 1\)/)
      const bal = (await leaveBalances(tx, emp, 2031))[0].types.find((t) => t.key === 'casual')!
      check('the balance shows the monthly number', bal.monthly === 1 && bal.allowance === 1, JSON.stringify({ m: bal.monthly, a: bal.allowance }))

      // ---- own days a year, and already used before being added (this leave year)
      await as(tx, hr)
      const now = leaveYearOf(todayIST())
      await saveEmployeeLeaveSetup(tx, hr, uE.id, { monthlyPaidLeaves: null, types: [{ typeId: casual.typeId, daysAYear: 10, usedBefore: 4 }, { typeId: sick.typeId, daysAYear: 2, usedBefore: 1.5 }] })
      const b = (await leaveBalances(tx, hr, now)).find((x) => x.userId === uE.id)!
      const c = b.types.find((t) => t.key === 'casual')!, s = b.types.find((t) => t.key === 'sick')!
      check('own days a year: Casual 10 and Sick 2 (not the type’s 6)', c.allowance === 10 && s.allowance === 2, `${c.allowance} ${s.allowance}`)
      check('already used counts this leave year: Casual 4 used, 6 left; Sick 0.5 left', c.used === 4 && c.left === 6 && s.left === 0.5, `${c.used}/${c.left} ${s.left}`)
      const next = (await leaveBalances(tx, hr, now + 1)).find((x) => x.userId === uE.id)!.types.find((t) => t.key === 'casual')!
      check('…but not next leave year', next.used === 0 && next.allowance === 10)
      const back = await employeeLeaveSetup(tx, hr, uE.id)
      check('the setup shows what was saved', back.types.find((t) => t.key === 'casual')?.daysAYear === 10 && back.types.find((t) => t.key === 'sick')?.usedBefore === 1.5 && back.monthlyPaidLeaves === null)

      // ---- special leave
      await as(tx, emp)
      const special = (await tx.execute<{ id: string }>(sql`select id from hr_leave_types where branch_id is null and key = 'special'`)).rows[0].id
      await throws(tx, 'an employee cannot apply for a special leave', () => applyLeave(tx, emp, { fromDay: '2031-09-01', toDay: '2031-09-01', leaveTypeId: special, reason: 'try special' }), /given by HR/)
      await throws(tx, 'an employee cannot give one', () => giveSpecialLeave(tx, emp, { userId: uC.id, fromDay: '2031-09-01', reason: 'friend' }), /Forbidden/)
      await throws(tx, 'nor save an approved leave straight into the table (RLS)', () => tx.insert(hrLeaves).values({ userId: uE.id, branchId: a.id, fromDay: '2031-09-02', toDay: '2031-09-02', kind: 'paid', leaveTypeId: special, days: 1, reason: 'sneaky', status: 'approved', appliedBy: uE.id, decidedBy: uE.id }), /row-level security/)
      await as(tx, hr)
      await throws(tx, 'HR cannot give themselves one', () => giveSpecialLeave(tx, hr, { userId: uHr.id, fromDay: '2031-09-01', reason: 'for myself' }), /themselves/)
      const days = await giveSpecialLeave(tx, hr, { userId: uE.id, fromDay: '2031-09-01', toDay: '2031-09-07', reason: 'family function' })
      check('special leave of days: approved at once, working days only (Mon-Sun = 6)', days.days === 6 && days.hours === null)
      const hours = await giveSpecialLeave(tx, hr, { userId: uE.id, fromDay: '2031-09-10', hours: 2, reason: 'hospital visit' })
      check('special leave of 2 hours: no days', hours.days === 0 && hours.hours === 2)
      await throws(tx, 'hours: half-hours up to 12', () => giveSpecialLeave(tx, hr, { userId: uE.id, fromDay: '2031-09-11', hours: 0.2, reason: 'too short' }), /0\.5 to 12/)
      const st = await tx.select({ status: hrLeaves.status, hours: hrLeaves.hours }).from(hrLeaves).where(sql`${hrLeaves.id} = ${hours.id}`)
      check('…saved approved', st[0]?.status === 'approved' && Number(st[0]?.hours) === 2)
      const casualAfter = (await leaveBalances(tx, hr, 2031)).find((x) => x.userId === uE.id)!.types.find((t) => t.key === 'casual')!
      check('a special leave takes nothing from Casual Leave', casualAfter.pending === 5 && casualAfter.used === 0, `${casualAfter.used}/${casualAfter.pending}`)
      await cancelSpecialLeave(tx, hr, days.id)
      check('HR takes it back', (await tx.select({ s: hrLeaves.status }).from(hrLeaves).where(sql`${hrLeaves.id} = ${days.id}`))[0]?.s === 'cancelled')

      // ---- attendance by card / face only
      const prof = (u: { id: string }, extra: Record<string, unknown>) => updateEmployee(tx, hr, u.id, { empCode: '', shiftStart: '09:00', shiftEnd: '18:00', cardUid: u.id === uF.id ? 'C0FFEE01' : 'C0FFEE02', ...extra })
      await prof(uF, { attendanceMode: 'face' })
      await prof(uC, { attendanceMode: 'card' })
      const [mode] = await tx.select({ m: hrEmployees.attendanceMode }).from(hrEmployees).where(sql`${hrEmployees.userId} = ${uF.id}`)
      check('HR sets "attendance by"', mode.m === 'face')
      await as(tx, kiosk)
      const byCard = await kioskTap(tx, kiosk, { who: 'C0FFEE01', photo: null, mime: null, lat: null, lng: null })
      check('face only: their card at the kiosk is refused', !byCard.ok && /with your face/.test(byCard.message), byCard.ok ? '' : byCard.message)
      const cardOk = await kioskTap(tx, kiosk, { who: 'C0FFEE02', photo: null, mime: null, lat: null, lng: null })
      check('card only: their card works', cardOk.ok, cardOk.ok ? '' : cardOk.message)

      // ---- manager
      await as(tx, emp)
      check('an employee gives tasks to nobody (no chart ticks)', (await receiversFor(tx, emp)).length === 0)
      await as(tx, hr)
      await prof(uE, { isManager: true, cardUid: null })
      await as(tx, emp)
      const to = await receiversFor(tx, emp)
      check('marked as a manager: gives tasks to everyone of the branch', [uF.id, uC.id, uHr.id].every((id) => to.some((p) => p.id === id)) && !to.some((p) => p.id === uE.id), String(to.length))
      const t = await createTask(tx, emp, { title: 'HR Opt task', assignedTo: uC.id, priority: 'normal' })
      check('…and the task is saved (RLS lets it through)', !!t.id)

      // ---- the employee dashboard: leaderboards and what being late costs this month
      const today = todayIST()
      await as(tx, { userId: uC.id, role: 'employee', branchId: a.id })
      await setTaskStatus(tx, { userId: uC.id, role: 'employee', branchId: a.id }, t.id, 'done')
      await tx.execute(sql`reset role`)
      const boards = await staffLeaderboards(tx, a.id, today.slice(0, 7), today)
      const top = boards.tasks[0]
      check('leaderboard by tasks: the one who finished a task leads, on time', top?.userId === uC.id && top.done === 1 && top.onTime === 1, JSON.stringify(top))
      check('…names and counts only (no titles)', !JSON.stringify(boards).includes('HR Opt task'))
      check('leaderboard by students: a list (nobody joined in this test branch)', Array.isArray(boards.students) && boards.students.length === 0)
      await as(tx, hr)
      await saveLateRules(tx, hr, { rules: [{ fromMins: 1, toMins: 20, deduct: false, cut: 'half_day', cutMinutes: null, userIds: [] }, { fromMins: 21, toMins: 45, deduct: true, cut: 'half_day', cutMinutes: null, userIds: [] }] })
      await tx.execute(sql`reset role`)
      await tx.insert(hrAttendance).values({ userId: uE.id, branchId: a.id, day: today, checkIn: '09:30:00', inSource: 'manual' })
      await as(tx, emp)
      const mine = await myHr(tx, emp, today.slice(0, 7))
      check('My HR: 30 minutes late today, the branch’s rule (21-45 min: half a day) costs 0.5 day', mine?.totals.late === 1 && mine.totals.lateCut === 0.5 && mine.lateRule.rules === 2, `${mine?.totals.late} / ${mine?.totals.lateCut}`)

      // ---- reset attendance (head office): records before the start day go, earlier days are not counted
      await tx.execute(sql`reset role`)
      const [uS] = await tx.insert(users).values({ name: 'HR Opt Head', email: 'hr-opt-head@test.invalid', passwordHash: 'x' }).returning()
      await tx.insert(userRoles).values({ userId: uS.id, role: 'super_admin' })
      const head: Actor = { userId: uS.id, role: 'super_admin', branchId: null }
      await tx.insert(hrAttendance).values({ userId: uE.id, branchId: a.id, day: '2025-06-02', checkIn: '09:00:00', inSource: 'manual' })
      await throws(tx, 'HR cannot reset attendance', async () => { await as(tx, hr); await resetAttendance(tx, hr, { branchId: a.id, from: today, confirm: 'RESET' }) }, /only head office/)
      await throws(tx, 'reset needs RESET typed', async () => { await as(tx, head); await resetAttendance(tx, head, { branchId: a.id, from: today, confirm: 'yes' }) }, /Type RESET/)
      await as(tx, head)
      const rs = await resetAttendance(tx, head, { branchId: a.id, from: today, confirm: 'reset' })
      await tx.execute(sql`reset role`)
      const left = (await tx.execute<{ day: string }>(sql`select day::text from hr_attendance where branch_id = ${a.id}`)).rows.map((r) => r.day)
      check('reset: the records before the start day are deleted, today stays', rs.deleted >= 1 && left.length > 0 && left.every((d) => d >= today), left.join(','))
      await as(tx, emp)
      const after = await myHr(tx, emp, today.slice(0, 7))
      await as(tx, head)
      const all2 = await resetAttendance(tx, head, { branchId: a.id, from: new Date(Date.parse(`${today}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10), confirm: 'RESET' })
      await tx.execute(sql`reset role`)
      const left2 = (await tx.execute(sql`select 1 from hr_attendance where branch_id = ${a.id}`)).rows.length
      const from2 = (await tx.execute<{ f: string }>(sql`select attendance_from::text as f from hr_settings where branch_id = ${a.id}`)).rows[0]?.f
      check('"Everything so far": today’s records go too, and today still counts from now', all2.deleted >= 1 && left2 === 0 && from2 === today, `${all2.deleted} ${left2} ${from2}`)
      await as(tx, emp)
      check('…and the days before it are not absent in My HR', after?.totals.absent === 0, String(after?.totals.absent))

      // ---- Settings -> Reset HR data: leaves, tasks and reports from a day too
      await tx.execute(sql`reset role`)
      const [lt] = (await tx.execute<{ id: string }>(sql`select id from hr_leave_types where key = 'casual' and (branch_id is null or branch_id = ${a.id}) limit 1`)).rows
      await tx.insert(hrLeaves).values({ userId: uE.id, branchId: a.id, fromDay: '2026-01-05', toDay: '2026-01-05', kind: 'paid', leaveTypeId: lt.id, days: 1, reason: 'HR test old leave', appliedBy: uE.id, status: 'pending' })
      await tx.execute(sql`insert into tasks (branch_id, title, assigned_by, assigned_to, created_at) values (${a.id}, 'HR test old task', ${uHr.id}, ${uE.id}, '2026-01-05T10:00:00+05:30')`)
      await as(tx, hr)
      await throws(tx, 'HR cannot reset HR data', () => resetHrData(tx, hr, { branchId: a.id, from: today, confirm: 'RESET', parts: { leaves: true } }), /only head office/)
      await as(tx, head)
      await throws(tx, 'reset needs something ticked', () => resetHrData(tx, head, { branchId: a.id, from: today, confirm: 'RESET', parts: {} }), /Tick what/)
      const rd = await resetHrData(tx, head, { branchId: a.id, from: today, confirm: 'reset', parts: { leaves: true, tasks: true, reports: true } })
      await tx.execute(sql`reset role`)
      const stR = (await tx.execute<{ l: string | null; r: string | null; a: string | null }>(sql`select leaves_from::text as l, reports_from::text as r, attendance_from::text as a from hr_settings where branch_id = ${a.id}`)).rows[0]
      const oldLeave = (await tx.execute<{ status: string }>(sql`select status from hr_leaves where user_id = ${uE.id} and reason = 'HR test old leave'`)).rows[0]
      const oldTask = (await tx.execute<{ status: string }>(sql`select status from tasks where title = 'HR test old task'`)).rows[0]
      check('Reset HR data: old waiting leaves and open tasks cancelled, leaves and reports counted from the day', rd.leaves >= 1 && rd.tasks >= 1 && oldLeave?.status === 'cancelled' && oldTask?.status === 'cancelled' && stR?.l === today && stR?.r === today, JSON.stringify(rd))

      // ---- take under admin: HR no longer sees them; the tablet and they themselves still do
      await as(tx, head)
      await setHeadOffice(tx, head, uF.id, true)
      const seen = async (who: Actor) => { await as(tx, who); return (await tx.execute(sql`select 1 from hr_employees where user_id = ${uF.id}`)).rows.length === 1 }
      check('under admin: HR does not see them', !(await seen(hr)))
      check('…head office does, the branch tablet does (to mark attendance), they see themselves', (await seen(head)) && (await seen(kiosk)) && (await seen({ userId: uF.id, role: 'employee', branchId: a.id })))
      await as(tx, hr)
      check('…not in HR’s Users & Staff either', !(await listUsers(tx, hr)).some((x) => x.id === uF.id))
      check('…HR sees only whether they are present today: not yet', (await coreToday(tx, hr, null)).some((c) => c.userId === uF.id && !c.present))
      await tx.execute(sql`reset role`)
      await tx.insert(hrAttendance).values({ userId: uF.id, branchId: a.id, day: today, checkIn: '09:05:00', inSource: 'face' }).onConflictDoUpdate({ target: [hrAttendance.userId, hrAttendance.day], set: { checkIn: '09:05:00' } })
      await as(tx, hr)
      const ct = (await coreToday(tx, hr, null)).find((c) => c.userId === uF.id)
      check('…present once they check in, with no time given to HR', !!ct?.present && !('checkIn' in (ct ?? {})) && (await tx.execute(sql`select 1 from hr_attendance where user_id = ${uF.id}`)).rows.length === 0)
      await as(tx, emp)
      check('…an employee without "See" on attendance gets nothing', (await coreToday(tx, emp, null)).length === 0)
      throw new Rollback()
    })
  } catch (e) {
    if (!(e instanceof Rollback)) { console.error(e); failed++ }
  } finally {
    await pool.end()
  }
  console.log(failed ? `\n${failed} FAILED` : '\nall checks passed (rolled back, DB untouched)')
  process.exit(failed ? 1 : 0)
}
main()
