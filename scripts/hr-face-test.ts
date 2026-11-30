// Face attendance on a branch tablet, and card taps confirmed from the phone, against the local dev DB in ONE
// rolled-back transaction: a tablet waits for head office, HR enrols a face on the approved tablet (consent, one face),
// the face check-in matches only its owner, the face numbers are never readable on the app's own connection, and a
// card tap counts only once the employee confirms it from inside the branch within 15 minutes. A tablet asked from the
// public link gets its own login when accepted, which signs in only on that tablet; Face save there needs the
// employee's own ID, and face attendance is a check, then Submit with a signed ticket.
// Run: npx dotenv -e .env.local -- tsx --conditions react-server scripts/hr-face-test.ts
import { sql } from 'drizzle-orm'
import { db, pool } from '../lib/db/client'
import { branches, hrAttendance, hrEmployees, userRoles, users } from '../lib/db/schema'
import { verifyPassword } from '../lib/auth/password'
import { applyTenant, type Actor, type Tx } from '../lib/db/withTenant'
import { recordTap } from '../modules/hr/core'
import { countedRecord } from '../modules/hr/days'
import { leavesBetween } from '../modules/hr/core'
import { todayIST } from '../lib/ist'
import { myHr } from '../modules/hr/my'
import { employeeMonth, employeeMonthSheet } from '../modules/hr/attendance'
import { shortLeaveLeft } from '../modules/hr/core'
import { confirmLocation, deviceStatus, enrolFace, faceList, faceStatus, facePeople, faceTap, myPendingConfirm, phoneShortLeave, publicBranches, publicDeviceStatus, phoneTap, rekeyTablet, removeFace, requestDevice, requestTabletPublic, saveBranchGeo, setDevice, tabletLoginCheck } from '../modules/hr/face'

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
// the server's own connection (withSystem), on the same transaction: the face functions' app-level checks still run
// exactly as withSystem: nobody signed in (no user id left over from an earlier step of the test)
const asSys = async (tx: Tx) => { await tx.execute(sql`reset role`); await tx.execute(sql`set local role techcadd_app`); await tx.execute(sql`select set_config('app.is_super', 'true', true), set_config('app.role', 'system', true), set_config('app.user_id', '', true), set_config('app.branch_id', '', true)`) }

// face "numbers": a random face, and the same face seen again (a little noise)
let seed = 7
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
const face = () => Array.from({ length: 128 }, () => Math.round((rnd() * 0.4 - 0.2) * 1e4) / 1e4)
const again = (f: number[]) => f.map((x) => Math.round((x + (rnd() - 0.5) * 0.02) * 1e4) / 1e4)
// the same face in other light: further off, still a strong match (about 0.25 away)
const shifted = (f: number[]) => f.map((x) => Math.round((x + (rnd() - 0.5) * 0.08) * 1e4) / 1e4)
const live = { blink: true as const, turn: true as const }

async function main() {
  try {
    await db.transaction(async (tx) => {
      const [a] = await tx.insert(branches).values({ code: 'HRFA', name: 'HR Test Face A' }).returning()
      const [b] = await tx.insert(branches).values({ code: 'HRFB', name: 'HR Test Face B' }).returning()
      const mk = async (branchId: string, name: string, code: string) => {
        const [u] = await tx.insert(users).values({ branchId, name: `HR Face ${name}`, email: `hr-face-test-${name.toLowerCase()}@test.invalid`, passwordHash: 'x' }).returning()
        await tx.insert(hrEmployees).values({ userId: u.id, branchId, empCode: `HRTF-${code}`, joiningDate: '2025-01-01' })
          .onConflictDoUpdate({ target: hrEmployees.userId, set: { empCode: `HRTF-${code}`, joiningDate: '2025-01-01' } })
        return u
      }
      const uH = await mk(a.id, 'Hr', 'H'), u1 = await mk(a.id, 'One', '1'), u2 = await mk(a.id, 'Two', '2'), u3 = await mk(a.id, 'Three', '3'), u4 = await mk(a.id, 'Four', '4')
      const [uK] = await tx.insert(users).values({ branchId: a.id, name: 'HR Face Kiosk', email: 'hr-face-test-kiosk@test.invalid', passwordHash: 'x' }).returning()
      const [uHo] = await tx.insert(users).values({ branchId: b.id, name: 'HR Face HO', email: 'hr-face-test-ho@test.invalid', passwordHash: 'x' }).returning()
      const hr: Actor = { userId: uH.id, role: 'hr', branchId: a.id }
      const kiosk: Actor = { userId: uK.id, role: 'kiosk', branchId: a.id, perms: ['kiosk:create'] }
      const kioskB: Actor = { ...kiosk, branchId: b.id }
      const ho: Actor = { userId: uHo.id, role: 'super_admin', branchId: null }
      const emp = (u: { id: string }): Actor => ({ userId: u.id, role: 'employee', branchId: a.id })

      // ---- the tablet
      await asSys(tx)
      await throws(tx, 'an employee cannot register a tablet', () => requestDevice(tx, emp(u1), { name: 'My phone' }), /kiosk login or HR/)
      const dev = await requestDevice(tx, kiosk, { name: 'Reception tablet', userAgent: 'test' })
      check('a tablet asks to be one and waits (with a code to tell head office)', (await deviceStatus(tx, kiosk, dev.secret)).status === 'pending' && /^TAB-/.test(dev.code))
      const f1 = face()
      await throws(tx, 'nothing works on a tablet not approved yet', () => enrolFace(tx, tx, hr, dev.secret, { userId: u1.id, descriptors: [f1, again(f1), again(f1)], consent: true }), /waiting for head office/)
      await as(tx, hr)
      await throws(tx, 'only head office approves a tablet', () => setDevice(tx, hr, dev.id, 'approve'), /Only head office/)
      await as(tx, ho)
      await setDevice(tx, ho, dev.id, 'approve')
      await asSys(tx)
      check('approved, the tablet shows it', (await deviceStatus(tx, kiosk, dev.secret)).status === 'approved')
      await throws(tx, 'a tablet works only for its own branch', () => faceTap(tx, tx, kioskB, dev.secret, { who: 'HRTF-1', action: 'in', descriptor: f1, liveness: live }, null), /another branch/)
      await throws(tx, 'a made-up secret is not a tablet', () => faceTap(tx, tx, kiosk, 'f'.repeat(64), { who: 'HRTF-1', action: 'in', descriptor: f1, liveness: live }, null), /not registered/)

      // ---- enrolment
      await throws(tx, 'enrolling needs the employee’s consent', () => enrolFace(tx, tx, hr, dev.secret, { userId: u1.id, descriptors: [f1, again(f1), again(f1)], consent: false as never }), /must agree/)
      await throws(tx, 'enrolling needs 3 looks', () => enrolFace(tx, tx, hr, dev.secret, { userId: u1.id, descriptors: [f1], consent: true }), /all the looks are needed/)
      await throws(tx, 'the looks must be one face', () => enrolFace(tx, tx, hr, dev.secret, { userId: u1.id, descriptors: [f1, again(f1), face()], consent: true }), /same face/)
      await throws(tx, 'an employee cannot enrol faces', () => enrolFace(tx, tx, emp(u2), dev.secret, { userId: u1.id, descriptors: [f1, again(f1), again(f1)], consent: true }), /Forbidden/)
      await enrolFace(tx, tx, hr, dev.secret, { userId: u1.id, descriptors: [f1, again(f1), again(f1)], consent: true })
      await throws(tx, 'one face, one employee: the same face cannot be enrolled for someone else', () => enrolFace(tx, tx, hr, dev.secret, { userId: u2.id, descriptors: [again(f1), again(f1), again(f1)], consent: true }), /another employee/)
      const f2 = face()
      await enrolFace(tx, tx, hr, dev.secret, { userId: u2.id, descriptors: [f2, again(f2), again(f2)], consent: true })
      await as(tx, hr)
      const st = await faceStatus(tx, a.id)
      check('HR sees who is enrolled (no face numbers)', st.has(u1.id) && st.has(u2.id) && !st.has(u3.id))
      const seen = (await tx.execute(sql`select 1 from hr_face_profiles`)).rows.length
      check('the face numbers cannot be read on the app’s own connection, even by HR', seen === 0)

      // ---- face check-in on the tablet
      await asSys(tx)
      await throws(tx, 'the live-face check (the blink) must be passed', () => faceTap(tx, tx, kiosk, dev.secret, { who: 'HRTF-1', action: 'in', descriptor: again(f1), liveness: { blink: false, turn: true } as never }, null), /blink your eyes/)
      const wrong = await faceTap(tx, tx, kiosk, dev.secret, { who: 'HRTF-1', action: 'in', descriptor: again(f2), liveness: live }, null)
      check('someone else’s face with my code: refused', !wrong.ok && /did not match/.test(wrong.message), wrong.message)
      const mism = (await tx.execute(sql`select 1 from audit_logs where action = 'face_mismatch' and entity_id = ${u1.id}`)).rows.length
      check('…and the mismatch is recorded', mism === 1)
      const notEnrolled = await faceTap(tx, tx, kiosk, dev.secret, { who: 'HRTF-3', action: 'in', descriptor: face(), liveness: live }, null)
      check('a face not enrolled yet: told to ask HR', !notEnrolled.ok && /not enrolled/.test(notEnrolled.message))
      const ok = await faceTap(tx, tx, kiosk, dev.secret, { who: 'HRTF-1', action: 'in', descriptor: again(f1), liveness: live }, null)
      check('my own face: checked in', ok.ok && ok.result === 'IN' && (ok.distance ?? 1) < 0.5, ok.message)
      const [r1] = await tx.select().from(hrAttendance).where(sql`${hrAttendance.userId} = ${u1.id}`)
      check('a face check-in needs no phone confirmation, and keeps the tablet and the match', !r1.inConfirmBy && r1.inDeviceId === dev.id && r1.inFaceDistance != null)
      const learnt = async (uid: string) => ((await tx.execute<{ n: number }>(sql`select jsonb_array_length(learned) as n from hr_face_profiles where user_id = ${uid}`)).rows[0]?.n ?? -1)
      check('learning: a near copy of the enrolled look is not kept', (await learnt(u1.id)) === 0)
      const twice = await faceTap(tx, tx, kiosk, dev.secret, { who: 'HRTF-1', action: 'in', descriptor: again(f1), liveness: live }, null)
      check('Check in again: not counted twice', !twice.ok, twice.message)
      await tx.execute(sql`reset role`)
      await tx.execute(sql`update hr_employees set attendance_mode = 'card' where user_id = ${u2.id}`)
      await asSys(tx)
      const cardOnly = await faceTap(tx, tx, kiosk, dev.secret, { who: 'HRTF-2', action: 'in', descriptor: again(f2), liveness: live }, null)
      check('attendance by card only: the face check is refused', !cardOnly.ok && /with your card/.test(cardOnly.message), cardOnly.message)
      await tx.execute(sql`reset role`)
      await tx.execute(sql`update hr_employees set attendance_mode = 'both' where user_id = ${u2.id}`)
      await asSys(tx)

      // ---- card taps confirmed from the phone
      const noGeo = await recordTap(tx, { userId: u3.id, branchId: a.id, source: 'reader', card: true })
      const [r3] = await tx.select().from(hrAttendance).where(sql`${hrAttendance.userId} = ${u3.id}`)
      check('no branch location set: a card tap needs no confirming', noGeo.result === 'IN' && !r3.inConfirmBy)
      await as(tx, emp(u4))
      await throws(tx, 'an employee cannot set the branch location', () => saveBranchGeo(tx, emp(u4), { branchId: a.id, lat: 30.7046, lng: 76.7179, radiusM: 150 }), /Forbidden/)
      await as(tx, ho)
      await throws(tx, 'the radius is 30 to 2000 m', () => saveBranchGeo(tx, ho, { branchId: a.id, lat: 30.7046, lng: 76.7179, radiusM: 5 }), /30 to 2000/)
      await saveBranchGeo(tx, ho, { branchId: a.id, lat: 30.7046, lng: 76.7179, radiusM: 150 })
      await asSys(tx)
      await recordTap(tx, { userId: u2.id, branchId: a.id, source: 'reader', card: true })
      const [r2] = await tx.select().from(hrAttendance).where(sql`${hrAttendance.userId} = ${u2.id}`)
      const mins = r2.inConfirmBy ? Math.round((r2.inConfirmBy.getTime() - Date.now()) / 60000) : -1
      check('location set: a card tap waits 15 minutes for the phone', mins >= 14 && mins <= 15, String(mins))
      await as(tx, emp(u2))
      const pend = await myPendingConfirm(tx, emp(u2))
      check('My HR shows the tap to confirm', pend?.side === 'in' && !!pend.time)
      check('…and it does not count until confirmed (not yet lapsed)', countedRecord(r2)?.checkIn === r2.checkIn)
      await asSys(tx)
      await throws(tx, 'from 1 km away: refused, with how far', () => confirmLocation(tx, emp(u2), { lat: 30.7136, lng: 76.7179, accuracy: 10 }), /about 1\d{3} m from the branch/)
      const done = await confirmLocation(tx, emp(u2), { lat: 30.7050, lng: 76.7181, accuracy: 15 })
      const [r2b] = await tx.select().from(hrAttendance).where(sql`${hrAttendance.userId} = ${u2.id}`)
      check('from inside the branch: confirmed, with the place', done.side === 'in' && done.metres < 150 && !!r2b.inConfirmedAt && r2b.inLat != null)
      await as(tx, emp(u2))
      check('nothing left to confirm', (await myPendingConfirm(tx, emp(u2))) === null)
      await asSys(tx)
      await throws(tx, 'confirming twice: nothing to confirm', () => confirmLocation(tx, emp(u2), { lat: 30.7050, lng: 76.7181 }), /Nothing to confirm/)

      // not confirmed in time
      await recordTap(tx, { userId: u4.id, branchId: a.id, source: 'kiosk', card: true })
      await tx.execute(sql`update hr_attendance set in_confirm_by = now() - interval '1 minute' where user_id = ${u4.id}`)
      const [r4] = await tx.select().from(hrAttendance).where(sql`${hrAttendance.userId} = ${u4.id}`)
      const counted = countedRecord(r4)
      check('not confirmed in 15 minutes: the tap does not count ("Location Not Confirmed")', counted?.checkIn === null && counted.unconfirmed === true)
      await throws(tx, '…and cannot be confirmed late', () => confirmLocation(tx, emp(u4), { lat: 30.7046, lng: 76.7179 }), /15 minutes to confirm have passed/)
      // My HR / dashboard: the lapsed tap is not "checked in" (else only Check out is offered and the server refuses it)
      await as(tx, emp(u4))
      const mine4 = await myHr(tx, emp(u4))
      await asSys(tx)
      check('…and My HR / the dashboard show not checked in (Check in offered)', !!mine4 && mine4.todayRec?.checkIn == null, JSON.stringify(mine4?.todayRec))
      const p4 = await phoneTap(tx, emp(u4), { action: 'in', lat: 30.7047, lng: 76.718, accuracy: 10 }, { data: Buffer.from('jpeg'), mime: 'image/jpeg' })
      check('…and Check in from their own login then works', p4.ok && p4.result === 'IN', p4.message)

      // ---- removing a face, switching a tablet off
      await asSys(tx)
      await removeFace(tx, tx, hr, u2.id)
      await as(tx, hr)
      check('HR removes a face', !(await faceStatus(tx, a.id)).has(u2.id))
      await as(tx, ho)
      await setDevice(tx, ho, dev.id, 'revoke')
      await asSys(tx)
      await throws(tx, 'a tablet switched off by head office stops working', () => faceTap(tx, tx, kiosk, dev.secret, { who: 'HRTF-1', action: 'out', descriptor: again(f1), liveness: live }, null), /switched off/)
      // ---- a tablet from the public link, with its own login
      await tx.execute(sql`update branches set status = 'active' where id = ${a.id}`)
      await asSys(tx)
      check('the public link lists active branches', (await publicBranches(tx)).some((x) => x.id === a.id))
      await throws(tx, 'the link needs a tablet name', () => requestTabletPublic(tx, { name: 'x', branchId: a.id }), /Name the tablet/)
      await throws(tx, 'the link needs a real branch', () => requestTabletPublic(tx, { name: 'Front desk', branchId: '00000000-0000-0000-0000-000000000000' }), /Pick the branch/)
      const t2 = await requestTabletPublic(tx, { name: 'Front desk', branchId: a.id, userAgent: 'test', ip: '10.0.0.9' })
      const ps = await publicDeviceStatus(tx, t2.secret)
      check('asked from the link: waiting, with its code and branch', ps.status === 'pending' && 'branch' in ps && ps.branch === a.name && ps.login === null)
      check('a made-up key shows nothing', (await publicDeviceStatus(tx, 'a'.repeat(64))).status === 'none')
      await as(tx, ho)
      const login = await setDevice(tx, ho, t2.id, 'approve')
      check('accepting it makes its own login, shown once (login ID and password)', !!login && /@techcadd\.tablet$/.test(login.email) && login.password.length >= 12)
      await asSys(tx)
      const [tu] = await tx.select().from(users).where(sql`${users.email} = ${login!.email}`)
      const roles = (await tx.select().from(userRoles).where(sql`${userRoles.userId} = ${tu.id}`)).map((r) => r.role)
      check('…the Attendance Kiosk role, of that branch, switched on', roles.join() === 'attendance_kiosk' && tu.branchId === a.id && tu.isActive && !tu.mustChangePassword)
      check('…and the password works', await verifyPassword(tu.passwordHash, login!.password))
      const ps2 = await publicDeviceStatus(tx, t2.secret)
      check('the tablet shows its login ID once accepted (never the password)', ps2.status === 'approved' && 'login' in ps2 && ps2.login === login!.email && !JSON.stringify(ps2).includes(login!.password))
      check('the tablet’s login signs in on its own tablet', (await tabletLoginCheck(tx, tu.id, t2.secret)) === 'ok')
      check('…on another browser or with cookies cleared: a new key for this browser (no new request)', (await tabletLoginCheck(tx, tu.id, dev.secret)) === 'rekey' && (await tabletLoginCheck(tx, tu.id, null)) === 'rekey')
      check('any other login: no say', (await tabletLoginCheck(tx, u1.id, null)) === null)
      await as(tx, ho)
      const again2 = await setDevice(tx, ho, t2.id, 'password')
      await asSys(tx)
      const [tu2] = await tx.select().from(users).where(sql`${users.id} = ${tu.id}`)
      check('“New password” gives another one; the old one stops working', !!again2 && again2.email === login!.email && again2.password !== login!.password
        && (await verifyPassword(tu2.passwordHash, again2.password)) && !(await verifyPassword(tu2.passwordHash, login!.password)))

      // the tablet's own login: Face save (the employee types their own ID) and attendance with Submit
      const tab: Actor = { userId: tu.id, role: 'attendance_kiosk', branchId: a.id, perms: ['kiosk:create'] }
      await tx.execute(sql`reset role`)
      const u5 = await mk(a.id, 'Five', '5')
      await as(tx, tab)
      const ppl = await facePeople(tx, tab)
      await as(tx, ho)
      const all = await faceList(tx, ho)
      const onlyB = await faceList(tx, ho, { branchId: b.id })
      const onlyA = await faceList(tx, ho, { branchId: a.id })
      check('Face enrolment, head office: all branches (no "pick a branch"), or the one picked, each face saved or not', onlyA.length > 0 && onlyA.every((p) => all.some((x) => x.userId === p.userId)) && all.some((p) => p.branchId === a.id && p.enrolledAt) && onlyB.every((p) => p.branchId === b.id))
      await as(tx, hr)
      check('…HR: their own branch only', (await faceList(tx, hr, { branchId: b.id })).every((p) => p.branchId === a.id))
      await as(tx, tab)
      check('the tablet login sees the branch’s employees for Face save', ppl.some((p) => p.userId === u5.id))
      await asSys(tx)
      const f5 = face()
      await throws(tx, 'Face save: someone else’s ID typed is refused', () => enrolFace(tx, tx, tab, t2.secret, { userId: u5.id, descriptors: [f5, again(f5), again(f5)], consent: true, confirmCode: 'HRTF-1' }), /not this employee/)
      await throws(tx, 'Face save: no ID typed is refused', () => enrolFace(tx, tx, tab, t2.secret, { userId: u5.id, descriptors: [f5, again(f5), again(f5)], consent: true }), /not this employee/)
      await enrolFace(tx, tx, tab, t2.secret, { userId: u5.id, descriptors: [f5, again(f5), again(f5)], consent: true, confirmCode: 'hrtf-5' })
      check('Face save with their own ID: saved', (await tx.execute(sql`select 1 from hr_face_profiles where user_id = ${u5.id}`)).rows.length === 1)
      const pre = await faceTap(tx, tx, tab, t2.secret, { who: 'HRTF-5', action: 'in', descriptor: again(f5), liveness: live }, null, { preview: true })
      const none = (await tx.select().from(hrAttendance).where(sql`${hrAttendance.userId} = ${u5.id}`)).length
      check('the check shows the name and time, and saves nothing yet', pre.ok && !!pre.preview?.token && pre.name === u5.name && none === 0)
      const bad = await faceTap(tx, tx, tab, t2.secret, { who: 'HRTF-5', action: 'in', descriptor: again(f5), liveness: live }, null, { token: pre.preview!.token.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A')) })
      check('Submit with a changed ticket: refused', !bad.ok && /Scan your face again/.test(bad.message))
      const swapped = await faceTap(tx, tx, tab, t2.secret, { who: 'HRTF-5', action: 'out', descriptor: again(f5), liveness: live }, null, { token: pre.preview!.token })
      check('Submit of a check-in ticket as a check-out: refused', !swapped.ok)
      const newLight = shifted(f5)
      const sub = await faceTap(tx, tx, tab, t2.secret, { who: 'HRTF-5', action: 'in', descriptor: newLight, liveness: live }, { data: Buffer.from('test-jpeg'), mime: 'image/jpeg' }, { token: pre.preview!.token, lat: 30.7047, lng: 76.718 })
      const [r5] = await tx.select().from(hrAttendance).where(sql`${hrAttendance.userId} = ${u5.id}`)
      check('Submit: checked in, at the scan’s time, with the location only (a picture sent is not kept)', sub.ok && sub.result === 'IN' && r5.inLat != null && r5.inDeviceId === t2.id && r5.inPhotoId == null, sub.message)
      const lr = (await tx.execute<{ n: number }>(sql`select jsonb_array_length(learned) as n from hr_face_profiles where user_id = ${u5.id}`)).rows[0]?.n
      check('learning: a strong match in new light is kept with the profile (and matches next time)', sub.ok && (sub.distance ?? 1) > 0.12 && (sub.distance ?? 1) < 0.38 && lr === 1, `${sub.distance} ${lr}`)
      // ---- short leave at the tablet: out for 1 or 2 hours (within the month's hours), back with the next face scan
      const sPre = await faceTap(tx, tx, tab, t2.secret, { who: 'HRTF-5', action: 'short', descriptor: again(f5), liveness: live }, null, { preview: true })
      check('short leave: the check says how many hours are left this month (2 by default)', sPre.ok && sPre.preview?.action === 'short' && sPre.preview.shortLeft === 2, JSON.stringify(sPre.preview ?? sPre.message))
      const s3 = await faceTap(tx, tx, tab, t2.secret, { who: 'HRTF-5', action: 'short', hours: 3, descriptor: again(f5), liveness: live }, null, { token: sPre.preview!.token })
      check('…3 hours is not an option', !s3.ok && /1 hour or 2/.test(s3.message))
      const sOut = await faceTap(tx, tx, tab, t2.secret, { who: 'HRTF-5', action: 'short', hours: 2, descriptor: again(f5), liveness: live }, null, { token: sPre.preview!.token })
      check('…2 hours taken: out on short leave', sOut.ok && sOut.result === 'SHORT_OUT', sOut.message)
      const sTwice = await faceTap(tx, tx, tab, t2.secret, { who: 'HRTF-5', action: 'short', descriptor: again(f5), liveness: live }, null, { preview: true })
      check('…a second one while out is refused', !sTwice.ok && /already/.test(sTwice.message))
      const bPre = await faceTap(tx, tx, tab, t2.secret, { who: 'HRTF-5', action: 'auto', descriptor: again(f5), liveness: live }, null, { preview: true })
      check('…the next face scan is the return (not a check-out)', bPre.ok && bPre.preview?.action === 'back')
      const bk = await faceTap(tx, tx, tab, t2.secret, { who: 'HRTF-5', action: 'auto', descriptor: again(f5), liveness: live }, null, { token: bPre.preview!.token })
      check('…back from short leave', bk.ok && bk.result === 'BACK' && bk.overstayMins === 0, bk.message)
      const sNone = await faceTap(tx, tx, tab, t2.secret, { who: 'HRTF-5', action: 'short', descriptor: again(f5), liveness: live }, null, { preview: true })
      check('…the month’s 2 hours used: no more short leave', !sNone.ok && /no short leave left/.test(sNone.message))
      const lv = (await leavesBetween(tx, [u5.id], todayIST(), todayIST())).get(u5.id)?.get(todayIST())
      check('…its hours excuse late / early minutes that day', lv?.hours === 2 && lv.typeName === 'Short Leave')
      const pre2 = await faceTap(tx, tx, tab, t2.secret, { who: 'HRTF-5', action: 'out', descriptor: again(f5), liveness: live }, null, { preview: true })
      const realNow = Date.now
      Date.now = () => realNow() + 4 * 60_000
      const late = await faceTap(tx, tx, tab, t2.secret, { who: 'HRTF-5', action: 'out', descriptor: again(f5), liveness: live }, null, { token: pre2.preview!.token })
      Date.now = realNow
      check('Submit more than 3 minutes after the scan: scan again', !late.ok && /Too long/.test(late.message))

      // attendance from the employee's own phone (0154): their face saved at the tablet, the picture and the location kept
      await tx.execute(sql`reset role`)
      const u6 = await mk(a.id, 'Six', '6')
      await asSys(tx)
      const pic = { data: Buffer.from('phone-jpeg'), mime: 'image/jpeg' }
      const near = { lat: 30.7050, lng: 76.7181, accuracy: 15 }
      const noFace = await phoneTap(tx, emp(u6), { action: 'in', ...near }, pic)
      const [r6] = await tx.select().from(hrAttendance).where(sql`${hrAttendance.userId} = ${u6.id}`)
      check('Own login, no face saved: the picture and the place are enough (checked in)', noFace.ok && noFace.result === 'IN' && r6?.inSource === 'phone' && r6.inPhotoId != null && r6.inLat === 30.705 && r6.inFaceDistance == null, noFace.message)
      const noFaceFar = await phoneTap(tx, emp(u6), { action: 'out', lat: 30.7136, lng: 76.7179, accuracy: 10 }, pic)
      check('…but still from inside the branch', !noFaceFar.ok && /from the branch/.test(noFaceFar.message), noFaceFar.message)
      const wrongFace = await phoneTap(tx, emp(u5), { action: 'out', descriptor: face(), liveness: live, ...near }, pic)
      check('Own login: face numbers sent anyway must still be theirs', !wrongFace.ok && /did not match/.test(wrongFace.message), wrongFace.message)
      const other = await phoneTap(tx, emp(u5), { action: 'out', descriptor: face(), liveness: live, ...near }, pic)
      check('Phone: someone else’s face: refused', !other.ok && /did not match/.test(other.message), other.message)
      const far = await phoneTap(tx, emp(u5), { action: 'out', descriptor: again(f5), liveness: live, lat: 30.7136, lng: 76.7179, accuracy: 10 }, pic)
      check('Phone: from 1 km away: refused, with how far', !far.ok && /about 1\d{3} m from the branch/.test(far.message), far.message)
      const noPic = await phoneTap(tx, emp(u5), { action: 'out', descriptor: again(f5), liveness: live, ...near }, null)
      check('Phone: no picture: refused', !noPic.ok && /No picture/.test(noPic.message), noPic.message)
      await throws(tx, 'Phone: no location: refused', () => phoneTap(tx, emp(u5), { action: 'out', descriptor: again(f5), liveness: live, lat: NaN, lng: NaN }, pic), /location/)
      await tx.update(hrAttendance).set({ checkIn: '00:00:01' }).where(sql`${hrAttendance.userId} = ${u5.id}`)
      const pOut = await phoneTap(tx, emp(u5), { action: 'out', descriptor: again(f5), liveness: live, ...near }, pic)
      const [r5b] = await tx.select().from(hrAttendance).where(sql`${hrAttendance.userId} = ${u5.id}`)
      check('Phone: checked out, with the picture and the location (in by tablet: location only)', pOut.ok && pOut.result === 'OUT' && r5b.outSource === 'phone' && r5b.outPhotoId != null && r5b.outLat === 30.705 && r5b.inPhotoId == null, pOut.message)
      // a first check-in of the day from the phone (a new attendance row), with the picture and the place
      await tx.execute(sql`reset role`)
      const u7 = await mk(a.id, 'Seven', '7')
      await asSys(tx)
      const f7 = face()
      await enrolFace(tx, tx, tab, t2.secret, { userId: u7.id, descriptors: [f7, again(f7), again(f7)], consent: true, confirmCode: 'HRTF-7' })
      const pIn = await phoneTap(tx, emp(u7), { action: 'in', descriptor: again(f7), liveness: live, ...near }, pic)
      const [r7] = await tx.select().from(hrAttendance).where(sql`${hrAttendance.userId} = ${u7.id}`)
      check('Phone: first check-in of the day: saved, picture and location', pIn.ok && pIn.result === 'IN' && r7?.inSource === 'phone' && r7.inPhotoId != null && r7.inLat === 30.705, pIn.message)
      const pAgain = await phoneTap(tx, emp(u5), { action: 'out', descriptor: again(f5), liveness: live, ...near }, pic)
      const pics = (await tx.execute(sql`select 1 from hr_attendance_photos where user_id = ${u5.id}`)).rows.length
      check('Phone: again after checking out: nothing saved, no extra picture kept', !pAgain.ok && pics === 1, `${pAgain.message} ${pics}`)

      // ---- short leave from the employee's own login (0158): out and back saved with the time, the time away counted
      const slFar = await phoneShortLeave(tx, emp(u7), { action: 'out', lat: 30.7136, lng: 76.7179, accuracy: 10 })
      check('Own-login short leave: from outside the branch: refused', !slFar.ok && /from the branch/.test(slFar.message), slFar.message)
      const slNotIn = await phoneShortLeave(tx, emp(u6), { action: 'back', ...near }, pic)
      check('…"I am back" without being out: refused', !slNotIn.ok && /not out on a short leave/.test(slNotIn.message), slNotIn.message)
      const slOut = await phoneShortLeave(tx, emp(u7), { action: 'out', ...near })
      const [o7] = (await tx.execute<{ hours: string; via: string; out_lat: number }>(sql`select hours, via, out_lat from hr_short_leaves where user_id = ${u7.id} and back_at is null`)).rows
      check('…out: the time saved, from their own login, with the place, allowed up to the hours left (2)', slOut.ok && o7?.via === 'phone' && Number(o7.hours) === 2 && o7.out_lat === 30.705, slOut.message)
      const slTwice = await phoneShortLeave(tx, emp(u7), { action: 'out', ...near })
      check('…out again while out: refused', !slTwice.ok && /already/.test(slTwice.message), slTwice.message)
      // went out an hour ago (1 pm out, 2 pm back)
      await tx.execute(sql`reset role`)
      await tx.execute(sql`update hr_short_leaves set out_at = now() - interval '60 minutes' where user_id = ${u7.id} and back_at is null`)
      await asSys(tx)
      const noPicBack = await phoneShortLeave(tx, emp(u7), { action: 'back', ...near })
      check('…"I am back" without a fresh picture: refused (0160)', !noPicBack.ok && /Take your picture/.test(noPicBack.message), noPicBack.message)
      const slBack = await phoneShortLeave(tx, emp(u7), { action: 'back', ...near }, pic)
      const [b7] = (await tx.execute<{ hours: string; back_lat: number; back_photo_id: string | null }>(sql`select hours, back_lat, back_photo_id from hr_short_leaves where user_id = ${u7.id} and back_at is not null`)).rows
      check('…back after an hour: 1 hour counted (the time actually away), nothing over', slBack.ok && slBack.awayMins === 60 && slBack.overstayMins === 0 && Number(b7?.hours) === 1 && b7.back_lat === 30.705, slBack.message)
      const bp = b7?.back_photo_id ? (await tx.execute<{ user_id: string }>(sql`select user_id from hr_attendance_photos where id = ${b7.back_photo_id}`)).rows[0] : null
      check('…with the picture taken on "I am back", kept as theirs', bp?.user_id === u7.id)
      check('…1 hour of the month’s 2 left', (await shortLeaveLeft(tx, { userId: u7.id, branchId: a.id }, todayIST())).left === 1)
      // out again for 100 minutes with 1 hour left, and checks out without coming back: ended at the check-out, 40 min over
      await phoneShortLeave(tx, emp(u7), { action: 'out', ...near })
      await tx.execute(sql`reset role`)
      await tx.execute(sql`update hr_short_leaves set out_at = now() - interval '100 minutes' where user_id = ${u7.id} and back_at is null`)
      await tx.update(hrAttendance).set({ checkIn: '00:00:01' }).where(sql`${hrAttendance.userId} = ${u7.id}`)
      await asSys(tx)
      const coOut = await phoneTap(tx, emp(u7), { action: 'out', descriptor: again(f7), liveness: live, ...near }, pic)
      const left7 = (await tx.execute<{ hours: string; back_at: Date | null }>(sql`select hours, back_at from hr_short_leaves where user_id = ${u7.id} order by out_at desc limit 1`)).rows[0]
      check('…checking out while out ends the short leave at the check-out, within the hour left', coOut.ok && !!left7?.back_at && Number(left7.hours) === 1, coOut.message)
      await as(tx, ho)
      const mon7 = await employeeMonth(tx, ho, u7.id, todayIST().slice(0, 7))
      const d7 = mon7.rows.find((x) => x.day === todayIST())!
      check('Staff Attendance: 2 h 40 min away comes off the hours worked, the 40 min over is deducted', d7.info.awayMins === 160 && d7.info.overstayMins === 40 && d7.info.deductionMins >= 40 && d7.shortLeaves.length === 2 && d7.shortLeaves.every((x) => x.via === 'phone' && !!x.back), JSON.stringify(d7.info))
      check('Staff Attendance: the back picture is with that short leave (none when they checked out instead)', d7.shortLeaves.filter((x) => !!x.backPhotoId).length === 1 && d7.shortLeaves.some((x) => x.backPhotoId === null))
      const sheet7 = await employeeMonthSheet(tx, ho, u7.id, todayIST().slice(0, 7))
      check('Download month: the employee’s sheet with the totals and the short leaves', /Short leave time away \(taken off hours worked\),2h 40m/.test(sheet7.csv) && /Over short leave \(deducted\),40 min/.test(sheet7.csv) && sheet7.name.startsWith('attendance_HRTF-7_'), sheet7.csv.split('\r\n').slice(26, 32).join(' | '))
      await as(tx, emp(u6))
      await throws(tx, 'Download month: another employee’s needs "Download" (staff:export)', () => employeeMonthSheet(tx, emp(u6), u7.id, todayIST().slice(0, 7)), /Forbidden/)
      const own6 = await employeeMonthSheet(tx, emp(u6), u6.id, todayIST().slice(0, 7))
      check('…one’s own month: always', own6.csv.includes('Employee Code,HRTF-6'))
      await asSys(tx)

      // cookies cleared on the tablet: its own login signs in again and the same tablet gets a new key
      const nk = await rekeyTablet(tx, tu.id)
      check('re-key: the same tablet (its code), the new key works, the old one does not', !!nk && nk.code === t2.code && (await tabletLoginCheck(tx, tu.id, nk!.secret)) === 'ok'
        && (await tabletLoginCheck(tx, tu.id, t2.secret)) === 'rekey' && (await publicDeviceStatus(tx, nk!.secret)).status === 'approved')
      check('re-key: only for the tablet’s own login', (await rekeyTablet(tx, u1.id)) === null)

      // switched off, on again, removed
      await as(tx, ho)
      await setDevice(tx, ho, t2.id, 'revoke')
      await asSys(tx)
      const [tu3] = await tx.select().from(users).where(sql`${users.id} = ${tu.id}`)
      check('switching the tablet off switches its login off', !tu3.isActive && /switched off/.test(String(await tabletLoginCheck(tx, tu.id, t2.secret))))
      await as(tx, ho)
      const back = await setDevice(tx, ho, t2.id, 'approve')
      await asSys(tx)
      const [tu4] = await tx.select().from(users).where(sql`${users.id} = ${tu.id}`)
      check('switched on again: the same login, on again, its password kept (none shown)', back === null && tu4.isActive && (await verifyPassword(tu4.passwordHash, again2!.password)))
      await as(tx, ho)
      await setDevice(tx, ho, t2.id, 'remove')
      await asSys(tx)
      const [tu5] = await tx.select().from(users).where(sql`${users.id} = ${tu.id}`)
      check('removing the tablet switches its login off', !tu5.isActive && (await publicDeviceStatus(tx, t2.secret)).status === 'none')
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
