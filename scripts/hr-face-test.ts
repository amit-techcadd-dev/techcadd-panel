// Face attendance on a branch tablet, and card taps confirmed from the phone, against the local dev DB in ONE
// rolled-back transaction: a tablet waits for head office, HR enrols a face on the approved tablet (consent, one face),
// the face check-in matches only its owner, the face numbers are never readable on the app's own connection, and a
// card tap counts only once the employee confirms it from inside the branch within 15 minutes.
// Run: npx dotenv -e .env.local -- tsx --conditions react-server scripts/hr-face-test.ts
import { sql } from 'drizzle-orm'
import { db, pool } from '../lib/db/client'
import { branches, hrAttendance, hrEmployees, users } from '../lib/db/schema'
import { applyTenant, type Actor, type Tx } from '../lib/db/withTenant'
import { recordTap } from '../modules/hr/core'
import { countedRecord } from '../modules/hr/days'
import { confirmLocation, deviceStatus, enrolFace, faceStatus, faceTap, myPendingConfirm, removeFace, requestDevice, saveBranchGeo, setDevice } from '../modules/hr/face'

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
const asSys = async (tx: Tx) => { await tx.execute(sql`reset role`); await tx.execute(sql`set local role techcadd_app`); await tx.execute(sql`select set_config('app.is_super', 'true', true), set_config('app.role', 'system', true)`) }

// face "numbers": a random face, and the same face seen again (a little noise)
let seed = 7
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
const face = () => Array.from({ length: 128 }, () => Math.round((rnd() * 0.4 - 0.2) * 1e4) / 1e4)
const again = (f: number[]) => f.map((x) => Math.round((x + (rnd() - 0.5) * 0.02) * 1e4) / 1e4)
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
      await throws(tx, 'enrolling needs 3 looks', () => enrolFace(tx, tx, hr, dev.secret, { userId: u1.id, descriptors: [f1], consent: true }), /3 times/)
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
      await throws(tx, 'the live-face check must be passed', () => faceTap(tx, tx, kiosk, dev.secret, { who: 'HRTF-1', action: 'in', descriptor: again(f1), liveness: { blink: true, turn: false } as never }, null), /blink and turn/)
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
      const twice = await faceTap(tx, tx, kiosk, dev.secret, { who: 'HRTF-1', action: 'in', descriptor: again(f1), liveness: live }, null)
      check('Check in again: not counted twice', !twice.ok, twice.message)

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

      // ---- removing a face, switching a tablet off
      await asSys(tx)
      await removeFace(tx, tx, hr, u2.id)
      await as(tx, hr)
      check('HR removes a face', !(await faceStatus(tx, a.id)).has(u2.id))
      await as(tx, ho)
      await setDevice(tx, ho, dev.id, 'revoke')
      await asSys(tx)
      await throws(tx, 'a tablet switched off by head office stops working', () => faceTap(tx, tx, kiosk, dev.secret, { who: 'HRTF-1', action: 'out', descriptor: again(f1), liveness: live }, null), /switched off/)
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
