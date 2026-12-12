// Face attendance (migration 0141).
// Tablets: a branch tablet asks to be one (from the kiosk login, or HR signed in on it) and keeps a secret in its
// browser; head office approves it. Face enrolment and the face check-in work only on an approved tablet of the
// person's branch.
// Faces: HR enrols an employee on the tablet (3 looks, the employee's consent ticked); only the face "numbers" (128 per
// look, worked out in the tablet's browser) are kept, on the server's own connection - never a photo.
// Check-in / check-out on the tablet: the employee types their code, presses Check in or Check out, passes the liveness
// challenge (blink, turn the head) and their face is matched against their own enrolled looks (distance below
// MATCH_DISTANCE). The tablet keeps the location only, no picture. From their own phone (My HR, phoneTap) the face
// saved here is matched too, and the picture and the location are both kept.
// Card taps: confirmed from the employee's phone ("I am at the branch", GPS within the branch's radius) within
// CONFIRM_MINUTES, when the branch has its location set.
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { and, eq, isNull, sql } from 'drizzle-orm'
import { z } from 'zod'
import { assertCan, can } from '@/lib/auth/permissions'
import { audit } from '@/lib/audit'
import { auditLogs, branches, hrAttendance, hrAttendancePhotos, hrEmployees, hrFaceProfiles, hrKioskDevices, hrSettings, hrShortLeaves, userRoles, users } from '@/lib/db/schema'
import { hashPassword } from '@/lib/auth/password'
import { serverSecret } from '@/lib/auth/secret'
import type { Actor, Tx } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'
import { branchRules, closeShortLeave, findEmployee, lapsed, nowIST, recordTap, shiftOn, shortLeaveLeft, type TapResult } from './core'
import { breakSpan, duration, toMinutes } from './days'

/** a tap that changed the day (a check-in / check-out, or out for / back from the free time) */
const saved = (r: TapResult['result']) => r === 'IN' || r === 'OUT' || r === 'BREAK_OUT' || r === 'BREAK_IN'

const UUID = /^[0-9a-f-]{36}$/i
const SECRET = /^[a-f0-9]{64}$/
/** A face matches its owner when the distance to one of their enrolled looks is below this (face-api: 0.6 is loose). */
export const MATCH_DISTANCE = 0.5
/** A check this close (and live) teaches the profile its new look; at most LEARN_KEEP looks are kept. */
export const LEARN_DISTANCE = 0.38
/** Finding who it is from the face alone (no ID typed): closer than this, and clearly closer than anyone else. */
export const IDENTIFY_DISTANCE = 0.45
export const IDENTIFY_MARGIN = 0.06
export const LEARN_KEEP = 6
const DIMS = 128
const sha = (v: string) => createHash('sha256').update(v).digest('hex')

// ---- tablets ------------------------------------------------------------------------------------------------------

export type DeviceRow = { id: string; branchId: string; branch: string | null; name: string; code: string; status: 'pending' | 'approved' | 'revoked'; userAgent: string | null; login: string | null
  requestedBy: string | null; requestedAt: string; approvedBy: string | null; approvedAt: string | null; lastSeenAt: string | null }

/**
 * A tablet asks to become one of the branch's (system connection, after the caller's checks): the kiosk login or
 * staff of the branch on the tablet. The secret goes back once and is kept in the tablet's browser.
 */
export async function requestDevice(sys: Tx, actor: Actor, p: { name: string; userAgent?: string | null }) {
  if (!actor.branchId) throw new Error('This login has no branch')
  if (!can(actor, 'create', 'kiosk') && !can(actor, 'update', 'staff')) throw new Error('Only the kiosk login or HR can register a tablet')
  const name = String(p.name ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 60)
  if (name.length < 2) throw new Error('Name the tablet (e.g. Reception tablet)')
  const [{ n }] = (await sys.execute<{ n: number }>(sql`select count(*)::int as n from hr_kiosk_devices where branch_id = ${actor.branchId} and status = 'pending'`)).rows
  if (n >= 5) throw new Error('Five tablets of this branch are already waiting for approval: ask head office to approve or remove them')
  const secret = randomBytes(32).toString('hex')
  const code = `TAB-${randomBytes(3).toString('hex').toUpperCase().slice(0, 4)}`
  const [d] = await sys.insert(hrKioskDevices).values({ branchId: actor.branchId, name, code, tokenHash: sha(secret), requestedBy: actor.userId, userAgent: String(p.userAgent ?? '').slice(0, 300) || null, lastSeenAt: new Date() })
    .returning({ id: hrKioskDevices.id })
  await sys.insert(auditLogs).values({ userId: actor.userId, branchId: actor.branchId, action: 'create', entity: 'hr_kiosk_device', entityId: d.id, after: { name, code } as never })
  return { id: d.id, secret, code }
}

/** The active branches a tablet can ask for (the public /tablet page): names only. */
export async function publicBranches(sys: Tx) {
  return sys.select({ id: branches.id, name: branches.name }).from(branches).where(sql`${branches.status} = 'active'`).orderBy(branches.name)
}

/**
 * A device asks to become a branch tablet from the public link (/tablet), signed out: its name and its branch. The
 * secret goes back once and is kept in the tablet's browser; head office then accepts it (Employees → Tablets), which
 * makes its own login.
 */
export async function requestTabletPublic(sys: Tx, p: { name: string; branchId: string; userAgent?: string | null; ip?: string | null }) {
  const name = String(p.name ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 60)
  if (name.length < 2) throw new Error('Name the tablet (e.g. Reception tablet)')
  if (!UUID.test(String(p.branchId ?? ''))) throw new Error('Pick the branch')
  const [b] = await sys.select({ id: branches.id }).from(branches).where(sql`${branches.id} = ${p.branchId} AND ${branches.status} = 'active'`)
  if (!b) throw new Error('Pick the branch')
  const [{ n }] = (await sys.execute<{ n: number }>(sql`select count(*)::int as n from hr_kiosk_devices where branch_id = ${b.id} and status = 'pending'`)).rows
  if (n >= 5) throw new Error('Five tablets of this branch are already waiting for head office. Ask head office to accept or remove them first.')
  const secret = randomBytes(32).toString('hex')
  const code = `TAB-${randomBytes(3).toString('hex').toUpperCase().slice(0, 4)}`
  const [d] = await sys.insert(hrKioskDevices).values({ branchId: b.id, name, code, tokenHash: sha(secret), userAgent: String(p.userAgent ?? '').slice(0, 300) || null, requestedIp: p.ip ?? null, lastSeenAt: new Date() })
    .returning({ id: hrKioskDevices.id })
  await sys.insert(auditLogs).values({ branchId: b.id, action: 'create', entity: 'hr_kiosk_device', entityId: d.id, after: { name, code, from: 'link' } as never })
  return { id: d.id, secret, code }
}

/** A tablet login's password: easy to type on a tablet, hard to guess (about 60 bits). */
const tabletPassword = () => {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789'
  const b = randomBytes(12)
  return Array.from(b, (x) => abc[x % abc.length]).join('').replace(/(.{4})(?!$)/g, '$1-')
}

/** Makes (or gives a new password to) the tablet's own login: the Attendance Kiosk role, of the tablet's branch. */
async function tabletLogin(tx: Tx, actor: Actor, d: typeof hrKioskDevices.$inferSelect, fresh: boolean) {
  const password = tabletPassword()
  const passwordHash = await hashPassword(password)
  if (d.userId) {
    const [u] = await tx.update(users).set({ isActive: true, ...(fresh ? { passwordHash, mustChangePassword: false } : {}) }).where(eq(users.id, d.userId)).returning({ email: users.email })
    if (u) return fresh ? { email: u.email, password } : null
  }
  const [b] = await tx.select({ name: branches.name }).from(branches).where(eq(branches.id, d.branchId))
  const email = `${d.code.toLowerCase()}@techcadd.tablet`
  const [u] = await tx.insert(users).values({ name: `${d.name} (${d.code})`.slice(0, 80), email, branchId: d.branchId, passwordHash, mustChangePassword: false, branchMade: false }).returning({ id: users.id })
  await tx.insert(userRoles).values({ userId: u.id, role: 'attendance_kiosk' })
  await tx.update(hrKioskDevices).set({ userId: u.id }).where(eq(hrKioskDevices.id, d.id))
  await audit(tx, actor, { action: 'create', entity: 'user', entityId: u.id, after: { tablet: d.code, branch: b?.name, role: 'attendance_kiosk' } })
  return { email, password }
}

/**
 * Whether a login may sign in here: a tablet's own login only on that tablet (its key, in this browser's cookie), and
 * only while head office keeps it on. Any other login: null (no say).
 */
export async function tabletLoginCheck(sys: Tx, userId: string, secret: string | null | undefined): Promise<'ok' | 'rekey' | string | null> {
  const [d] = await sys.select({ tokenHash: hrKioskDevices.tokenHash, status: hrKioskDevices.status }).from(hrKioskDevices).where(eq(hrKioskDevices.userId, userId))
  if (!d) return null
  if (d.status !== 'approved') return 'This tablet has been switched off by head office.'
  // the key is gone (cookies cleared, a new browser on the tablet): the tablet's own login and password bring it back -
  // a new key for this browser (rekeyTablet), no new registration; the old key stops working
  if (!secret || !SECRET.test(secret) || sha(secret) !== d.tokenHash) return 'rekey'
  return 'ok'
}

/**
 * The approved tablet of this tablet login gets a new key (this browser's cookie): after cookies were cleared, its own
 * login signing in again is enough - head office does not accept it again. The old key stops working. Audited.
 */
export async function rekeyTablet(sys: Tx, userId: string, ip?: string | null): Promise<{ secret: string; code: string } | null> {
  const [d] = await sys.select({ id: hrKioskDevices.id, branchId: hrKioskDevices.branchId, code: hrKioskDevices.code, status: hrKioskDevices.status }).from(hrKioskDevices).where(eq(hrKioskDevices.userId, userId))
  if (!d || d.status !== 'approved') return null
  const secret = randomBytes(32).toString('hex')
  await sys.update(hrKioskDevices).set({ tokenHash: sha(secret), lastSeenAt: new Date() }).where(eq(hrKioskDevices.id, d.id))
  await sys.insert(auditLogs).values({ userId, branchId: d.branchId, action: 'tablet_rekey', entity: 'hr_kiosk_device', entityId: d.id, after: { code: d.code, ip: ip ?? null } as never })
  return { secret, code: d.code }
}

/** The tablet a secret belongs to (system connection); seen now. */
export async function deviceBySecret(sys: Tx, secret: string | null | undefined) {
  if (!secret || !SECRET.test(secret)) return null
  const [d] = await sys.select().from(hrKioskDevices).where(eq(hrKioskDevices.tokenHash, sha(secret)))
  if (d) await sys.update(hrKioskDevices).set({ lastSeenAt: new Date() }).where(eq(hrKioskDevices.id, d.id))
  return d ?? null
}

/** An approved tablet of the actor's branch, or a plain refusal. */
export async function approvedDevice(sys: Tx, actor: Actor, secret: string | null | undefined) {
  const d = await deviceBySecret(sys, secret)
  if (!d) throw new Error('This device is not registered as a branch tablet')
  if (d.status !== 'approved') throw new Error(d.status === 'pending' ? `This tablet (${d.code}) is waiting for head office to approve it` : 'This tablet has been switched off by head office')
  if (d.branchId !== actor.branchId) throw new Error('This tablet belongs to another branch')
  return d
}

/** What the tablet shows about itself. */
export async function deviceStatus(sys: Tx, actor: Actor, secret: string | null | undefined) {
  const d = await deviceBySecret(sys, secret)
  if (!d) return { status: 'none' as const }
  return { status: d.status as 'pending' | 'approved' | 'revoked', code: d.code, name: d.name, otherBranch: d.branchId !== actor.branchId }
}

/**
 * What the public /tablet page shows (signed out, by the tablet's own key): waiting, accepted (with its login ID, never
 * the password), switched off, or not asked yet.
 */
export async function publicDeviceStatus(sys: Tx, secret: string | null | undefined) {
  const d = await deviceBySecret(sys, secret)
  if (!d) return { status: 'none' as const }
  const [b] = await sys.select({ name: branches.name }).from(branches).where(eq(branches.id, d.branchId))
  const [u] = d.userId && d.status === 'approved' ? await sys.select({ email: users.email, isActive: users.isActive }).from(users).where(eq(users.id, d.userId)) : []
  return { status: d.status as 'pending' | 'approved' | 'revoked', code: d.code, name: d.name, branch: b?.name ?? null, login: u?.isActive ? u.email : null }
}

export async function listDevices(tx: Tx, actor: Actor): Promise<DeviceRow[]> {
  assertCan(actor, 'read', 'staff')
  const res = await tx.execute<Record<string, string | null>>(sql`
    select d.id, d.branch_id, b.name as branch, d.name, d.code, d.status, d.user_agent, lu.email as login, coalesce(rq.name, 'the tablet link') as requested_by, d.requested_at, ap.name as approved_by, d.approved_at, d.last_seen_at
    from hr_kiosk_devices d left join users rq on rq.id = d.requested_by left join users ap on ap.id = d.approved_by
    left join branches b on b.id = d.branch_id left join users lu on lu.id = d.user_id
    where ${actor.branchId ? sql`d.branch_id = ${actor.branchId}` : sql`true`} order by (d.status = 'pending') desc, d.requested_at desc`)
  const iso = (v: string | null) => (v ? new Date(v).toISOString() : null)
  return res.rows.map((r) => ({ id: r.id!, branchId: r.branch_id!, branch: r.branch, name: r.name!, code: r.code!, status: r.status as DeviceRow['status'], userAgent: r.user_agent, login: r.login,
    requestedBy: r.requested_by, requestedAt: iso(r.requested_at)!, approvedBy: r.approved_by, approvedAt: iso(r.approved_at), lastSeenAt: iso(r.last_seen_at) }))
}

/**
 * Head office accepts, switches off or removes a tablet, or gives its login a new password. Accepting makes the
 * tablet's own login (shown here once: login ID and password); switching off or removing switches that login off.
 */
export async function setDevice(tx: Tx, actor: Actor, id: string, action: 'approve' | 'revoke' | 'remove' | 'password'): Promise<{ email: string; password: string } | null> {
  if (actor.role !== 'super_admin') throw new Error('Only head office approves branch tablets')
  if (!UUID.test(id)) throw new Error('Tablet not found')
  const [d] = await tx.select().from(hrKioskDevices).where(eq(hrKioskDevices.id, id))
  if (!d) throw new Error('Tablet not found')
  let login: { email: string; password: string } | null = null
  if (action === 'remove' || action === 'revoke') {
    if (d.userId) await tx.update(users).set({ isActive: false }).where(eq(users.id, d.userId))
    if (action === 'remove') await tx.delete(hrKioskDevices).where(eq(hrKioskDevices.id, id))
    else await tx.update(hrKioskDevices).set({ status: 'revoked' }).where(eq(hrKioskDevices.id, id))
  } else if (action === 'approve') {
    await tx.update(hrKioskDevices).set({ status: 'approved', approvedBy: actor.userId, approvedAt: new Date() }).where(eq(hrKioskDevices.id, id))
    login = await tabletLogin(tx, actor, d, !d.userId)
  } else {
    if (d.status !== 'approved') throw new Error('Accept the tablet first')
    login = await tabletLogin(tx, actor, d, true)
  }
  await audit(tx, actor, { action: action === 'password' ? 'reset_password' : action, entity: 'hr_kiosk_device', entityId: id })
  return login
}

// ---- faces --------------------------------------------------------------------------------------------------------

const descriptor = z.array(z.number().finite().min(-2).max(2)).length(DIMS)
const dist = (a: number[], b: number[]) => Math.sqrt(a.reduce((s, x, i) => s + (x - b[i]) ** 2, 0))

/** Who of the branch has a face enrolled (no face numbers): user id -> when. */
export async function faceStatus(tx: Tx, branchId: string): Promise<Map<string, string>> {
  const res = await tx.execute<{ user_id: string; enrolled_at: string }>(sql`select user_id, enrolled_at from hr_face_status(${branchId}::uuid)`)
  return new Map(res.rows.map((r) => [r.user_id, new Date(r.enrolled_at).toISOString()]))
}

export type FacePerson = { userId: string; name: string; empCode: string; designation: string | null; enrolledAt: string | null }
/** The branch's employees and whether their face is enrolled (HR on the tablet). */
export async function facePeople(tx: Tx, actor: Actor): Promise<FacePerson[]> {
  if (!can(actor, 'update', 'staff') && !can(actor, 'create', 'kiosk')) throw new Error('Forbidden: update staff')
  if (!actor.branchId) throw new Error('Pick a branch first')
  const st = await faceStatus(tx, actor.branchId)
  const rows = await tx.select({ userId: hrEmployees.userId, name: users.name, empCode: hrEmployees.empCode, designation: hrEmployees.designation }).from(hrEmployees)
    .innerJoin(users, eq(users.id, hrEmployees.userId)).where(and(eq(hrEmployees.branchId, actor.branchId), eq(hrEmployees.isActive, true), sql`${users.deletedAt} IS NULL AND ${users.isActive}`)).orderBy(users.name)
  return rows.map((r) => ({ ...r, enrolledAt: st.get(r.userId) ?? null }))
}

export type FaceRow = FacePerson & { branchId: string; branch: string }
/**
 * Face enrolment's list: every working employee and whether their face is saved (staff:read). Head office: every
 * branch (or the one picked); others: their own branch.
 */
export async function faceList(tx: Tx, actor: Actor, p: { branchId?: string | null } = {}): Promise<FaceRow[]> {
  // the page opens with "Edit staff" (saving faces) as well as with "See staff"
  if (!can(actor, 'update', 'staff')) assertCan(actor, 'read', 'staff')
  const branchId = actor.role === 'super_admin' ? (p.branchId && UUID.test(p.branchId) ? p.branchId : null) : actor.branchId
  if (actor.role !== 'super_admin' && !branchId) throw new Error('Pick a branch first')
  const rows = await tx.select({ userId: hrEmployees.userId, name: users.name, empCode: hrEmployees.empCode, designation: hrEmployees.designation, branchId: hrEmployees.branchId, branch: branches.name })
    .from(hrEmployees).innerJoin(users, eq(users.id, hrEmployees.userId)).innerJoin(branches, eq(branches.id, hrEmployees.branchId))
    .where(and(branchId ? eq(hrEmployees.branchId, branchId) : sql`true`, eq(hrEmployees.isActive, true), sql`${users.deletedAt} IS NULL AND ${users.isActive}`))
    .orderBy(branches.name, users.name)
  const status = new Map<string, string>()
  for (const b of [...new Set(rows.map((r) => r.branchId))]) for (const [k, v] of await faceStatus(tx, b)) status.set(k, v)
  return rows.map((r) => ({ ...r, enrolledAt: status.get(r.userId) ?? null }))
}

const enrolInput = z.object({
  userId: z.string().regex(UUID, 'Pick the employee'),
  descriptors: z.array(descriptor).min(3, 'Scan the face again: all the looks are needed').max(6),
  consent: z.literal(true, { error: 'The employee must agree (tick the consent box)' }),
  /** on the tablet's own login: the employee types their own ID, which must be the chosen employee's */
  confirmCode: z.string().trim().max(40).optional().nullable(),
})

/**
 * HR enrols (or enrols again) an employee's face on an approved tablet (staff:update). The looks must be of one face:
 * any two closer than the match distance allows, so a wrong person in one scan is caught.
 */
export async function enrolFace(tx: Tx, sys: Tx, actor: Actor, secret: string | null | undefined, raw: z.input<typeof enrolInput>) {
  const hr = can(actor, 'update', 'staff')
  if (!hr && !can(actor, 'create', 'kiosk')) throw new Error('Forbidden: update staff')
  const v = enrolInput.parse(raw)
  const device = await approvedDevice(sys, actor, secret)
  const [e] = await tx.select({ branchId: hrEmployees.branchId, isActive: hrEmployees.isActive, empCode: hrEmployees.empCode }).from(hrEmployees).where(eq(hrEmployees.userId, v.userId))
  if (!e || !e.isActive || e.branchId !== actor.branchId) throw new Error('Employee not found in this branch')
  // on the tablet's own login nobody from HR is there: the employee proves it is them by typing their own ID
  if (!hr && (v.confirmCode ?? '').toLowerCase() !== e.empCode.toLowerCase()) throw new Error('The employee ID typed is not this employee’s: type your own ID')
  for (let i = 0; i < v.descriptors.length; i++) for (let j = i + 1; j < v.descriptors.length; j++) {
    if (dist(v.descriptors[i], v.descriptors[j]) > 0.6) throw new Error('The scans do not look like the same face: scan again, one person in front of the camera')
  }
  // someone else's face already enrolled in the branch: refuse (one face, one employee)
  const others = await sys.select({ userId: hrFaceProfiles.userId, d: hrFaceProfiles.descriptors }).from(hrFaceProfiles).where(and(eq(hrFaceProfiles.branchId, e.branchId), sql`${hrFaceProfiles.userId} <> ${v.userId}`))
  const clash = others.find((o) => o.d.some((x) => v.descriptors.some((y) => dist(x, y) < MATCH_DISTANCE * 0.8)))
  if (clash) throw new Error('This face is already enrolled for another employee of the branch')
  const vals = { branchId: e.branchId, descriptors: v.descriptors.map((d) => d.map((x) => Math.round(x * 1e6) / 1e6)), consentAt: new Date(), enrolledBy: actor.userId, deviceId: device.id, enrolledAt: new Date(), learned: [] as number[][] }
  await sys.insert(hrFaceProfiles).values({ userId: v.userId, ...vals }).onConflictDoUpdate({ target: hrFaceProfiles.userId, set: vals })
  await audit(tx, actor, { action: 'enrol', entity: 'hr_face', entityId: v.userId, after: { looks: v.descriptors.length, device: device.code } })
}

/** HR removes an employee's enrolled face (they then cannot check in by face until enrolled again). */
export async function removeFace(tx: Tx, sys: Tx, actor: Actor, userId: string) {
  assertCan(actor, 'update', 'staff')
  if (!UUID.test(userId)) throw new Error('Employee not found')
  const [e] = await tx.select({ branchId: hrEmployees.branchId }).from(hrEmployees).where(eq(hrEmployees.userId, userId))
  if (!e || (actor.role !== 'super_admin' && e.branchId !== actor.branchId)) throw new Error('Employee not found')
  await sys.delete(hrFaceProfiles).where(eq(hrFaceProfiles.userId, userId))
  await audit(tx, actor, { action: 'delete', entity: 'hr_face', entityId: userId })
}

const LIVE = 'Look at the camera and blink your eyes when asked'
const tapInput = z.object({
  /** the employee code typed; empty = found from the face among the branch's enrolled faces */
  who: z.string().trim().max(120).default(''),
  /** auto = check in, or check out when already in (back from a short leave first); short = going out on short leave */
  action: z.enum(['in', 'out', 'auto', 'short']).default('auto'),
  /** a short leave's hours (1 or 2), chosen after the face matched */
  hours: z.coerce.number().optional().nullable(),
  descriptor,
  // the blink (a printed photo or a phone picture cannot); a head turn is no longer asked
  liveness: z.object({ blink: z.literal(true, { error: LIVE }), turn: z.boolean().optional() }, { error: LIVE }),
})
export type FaceAction = 'in' | 'out' | 'short' | 'back'
export type FaceTapResult = { ok: boolean; message: string; name?: string; result?: TapResult['result'] | 'SHORT_OUT' | 'BACK'; time?: string; distance?: number; match?: 'strong' | 'good' | 'fair'
  /** the check before Submit: who it is, the time to be saved and the ticket Submit sends back; a short leave: hours left this month */
  preview?: { token: string; at: string; action: FaceAction; empCode: string; shortLeft?: number }
  /** back from a short leave: minutes later than its hours (0 = on time) */
  overstayMins?: number }

/** A face check passed: whom, what and when, signed so that Submit saves exactly that (within 3 minutes). */
const TICKET_MS = 3 * 60_000
const signTicket = (t: { u: string; a: FaceAction; t: number; d: string }) => {
  const body = Buffer.from(JSON.stringify(t)).toString('base64url')
  return `${body}.${createHmac('sha256', serverSecret('AUTH_SECRET')).update(`face-ticket:${body}`).digest('base64url')}`
}
function readTicket(token: string | null | undefined): { u: string; a: FaceAction; t: number; d: string } | null {
  const [body, mac] = String(token ?? '').split('.')
  if (!body || !mac) return null
  const want = createHmac('sha256', serverSecret('AUTH_SECRET')).update(`face-ticket:${body}`).digest()
  const got = Buffer.from(mac, 'base64url')
  // exactly the signature's own text: a look-alike spelling (base64 padding bits) is not accepted
  if (got.length !== want.length || got.toString('base64url') !== mac || !timingSafeEqual(got, want)) return null
  try { return JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) } catch { return null }
}

/**
 * The tablet's face check-in / check-out (the kiosk login on an approved tablet). The employee is found by the code
 * typed, then their face must match one of their own enrolled looks. Card numbers typed at the kiosk go the card way
 * (kioskTap): a card needs the phone's confirmation, a face does not.
 */
export async function faceTap(tx: Tx, sys: Tx, actor: Actor, secret: string | null | undefined, raw: z.input<typeof tapInput>, photo: { data: Buffer; mime: string } | null,
  step: { preview?: boolean; token?: string | null; lat?: number | null; lng?: number | null } = {}): Promise<FaceTapResult> {
  assertCan(actor, 'create', 'kiosk')
  const v = tapInput.parse(raw)
  const device = await approvedDevice(sys, actor, secret)
  let who = v.who
  if (!who) {
    // no ID typed: whose face is it, among the branch's enrolled faces (their enrolled and learnt looks)?
    const all = await sys.select({ userId: hrFaceProfiles.userId, d: hrFaceProfiles.descriptors, learned: hrFaceProfiles.learned, code: hrEmployees.empCode, active: hrEmployees.isActive })
      .from(hrFaceProfiles).innerJoin(hrEmployees, eq(hrEmployees.userId, hrFaceProfiles.userId)).where(eq(hrFaceProfiles.branchId, actor.branchId!))
    const ranked = all.filter((p) => p.active && p.code).map((p) => ({ code: p.code!, d: Math.min(...[...p.d, ...(p.learned ?? [])].map((x) => dist(x, v.descriptor))) })).sort((a, b) => a.d - b.d)
    const best = ranked[0], next = ranked[1]
    if (!best || best.d >= IDENTIFY_DISTANCE) return { ok: false, message: 'Face not recognised. Type your employee code and try again, or ask HR to save your face.' }
    if (next && next.d - best.d < IDENTIFY_MARGIN) return { ok: false, message: 'Not sure who you are: type your employee code and scan again.' }
    who = best.code
  }
  const e = await findEmployee(tx, actor.branchId!, who)
  if (!e) return { ok: false, message: 'Not found. Check your employee code and try again, or ask HR.' }
  if (e.attendanceMode === 'card') return { ok: false, message: `${e.name.split(' ')[0]}, you mark attendance with your card: tap it on the reader.` }
  const [prof] = await sys.select({ d: hrFaceProfiles.descriptors, learned: hrFaceProfiles.learned }).from(hrFaceProfiles).where(eq(hrFaceProfiles.userId, e.userId))
  if (!prof) return { ok: false, message: `${e.name.split(' ')[0]}, your face is not enrolled yet: ask HR to enrol it on this tablet.` }
  // the enrolled looks and the ones learnt since
  const looks = [...prof.d, ...(prof.learned ?? [])]
  const d = Math.min(...looks.map((x) => dist(x, v.descriptor)))
  if (d >= MATCH_DISTANCE) {
    await sys.insert(auditLogs).values({ userId: actor.userId, branchId: actor.branchId, action: 'face_mismatch', entity: 'hr_attendance', entityId: e.userId, after: { distance: Math.round(d * 1000) / 1000, device: device.code } as never })
    return { ok: false, message: 'Your face did not match. Look straight at the camera in good light and try again, or ask HR.', distance: d }
  }
  const first = e.name.split(' ')[0]
  const dayNow = nowIST().day
  const [today] = await tx.select({ i: hrAttendance.checkIn, o: hrAttendance.checkOut, bo: hrAttendance.breakOut, bi: hrAttendance.breakIn }).from(hrAttendance).where(and(eq(hrAttendance.userId, e.userId), eq(hrAttendance.day, dayNow)))
  const [open] = await tx.select().from(hrShortLeaves).where(and(eq(hrShortLeaves.userId, e.userId), eq(hrShortLeaves.day, dayNow), isNull(hrShortLeaves.backAt)))
  let action: FaceAction = v.action === 'out' ? 'out' : 'in'
  let shortLeft: number | undefined
  if (v.action === 'short') {
    // going out on short leave: in today, not out yet, not already out on one, hours left this month
    if (open) return { ok: false, message: `${first}, you are out on a short leave already: scan your face to come back.`, name: e.name }
    if (!today?.i) return { ok: false, message: `${first}, check in first; then take the short leave.`, name: e.name }
    if (today.o) return { ok: false, message: `${first}, you have checked out today.`, name: e.name }
    shortLeft = (await shortLeaveLeft(tx, e, dayNow)).left
    if (shortLeft < 1) return { ok: false, message: `${first}, no short leave left this month${shortLeft > 0 ? ` (${shortLeft} hour left)` : ''}.`, name: e.name }
    action = 'short'
  } else if (v.action === 'auto') {
    // back from a short leave first; else check in, or check out when already in today
    if (open) action = 'back'
    else {
      if (today?.i && today.o) return { ok: false, message: `${first}, you have already checked in and out today.`, name: e.name, result: 'DONE' }
      action = today?.i ? 'out' : 'in'
      // a shift with free time (0180): out for it -> the next scan is back in; in the free time or after it, never
      // checked out for it -> back in too (a missed tap), until the shift ends
      if (today?.i && today.bo && !today.bi) action = 'in'
      else if (today?.i && !today.bo && !today.bi) {
        const sh = await shiftOn(tx, e.userId, dayNow), br = breakSpan(sh)
        const now = toMinutes(nowIST().time)!, end = toMinutes(sh.end)!
        if (br && now >= br.e && now < end && end > br.e) action = 'in'
      }
    }
  }
  // the check: nothing saved yet; the tablet shows the name, time and place and the employee presses Submit
  if (step.preview) {
    const at = Date.now()
    return { ok: true, message: 'Check and submit', name: e.name, distance: d,
      preview: { token: signTicket({ u: e.userId, a: action, t: at, d: device.id }), at: new Date(at).toISOString(), action, empCode: e.empCode, shortLeft } }
  }
  let at: Date | undefined
  if (step.token !== undefined) {
    const t = readTicket(step.token)
    if (!t || t.u !== e.userId || t.a !== action || t.d !== device.id) return { ok: false, message: 'Scan your face again, then press Submit.' }
    if (Date.now() - t.t > TICKET_MS) return { ok: false, message: 'Too long since the scan: scan your face again, then press Submit.' }
    at = new Date(t.t)
  }
  // short leave out / back: no attendance record changes
  if (action === 'short' || action === 'back') {
    const when = at ?? new Date()
    if (action === 'short') {
      const h = Number(v.hours)
      if (h !== 1 && h !== 2) return { ok: false, message: 'Pick 1 hour or 2 hours.' }
      const { left } = await shortLeaveLeft(tx, e, dayNow)
      if (h > left) return { ok: false, message: `${first}, only ${left} hour${left === 1 ? '' : 's'} of short leave left this month.` }
      await tx.insert(hrShortLeaves).values({ userId: e.userId, branchId: e.branchId, day: dayNow, hours: h, outAt: when, outDevice: device.id })
      await audit(tx, actor, { action: 'short_leave', entity: 'hr_attendance', entityId: e.userId, after: { day: dayNow, hours: h, out: when.toISOString(), device: device.code } })
      const back = new Date(when.getTime() + h * 3_600_000)
      return { ok: true, result: 'SHORT_OUT', name: e.name, time: nowIST(when).time, distance: d,
        message: `${first}: short leave of ${h} hour${h === 1 ? '' : 's'}. Be back by ${nowIST(back).time.slice(0, 5)} and scan your face.` }
    }
    if (!open) return { ok: false, message: `${first}, you are not out on a short leave.` }
    // one taken from their own login counts the time actually away (closeShortLeave)
    const closed = await closeShortLeave(tx, e.userId, dayNow, when)
    await tx.update(hrShortLeaves).set({ backDevice: device.id }).where(eq(hrShortLeaves.id, open.id))
    const overstayMins = closed?.overstayMins ?? 0
    await audit(tx, actor, { action: 'short_leave_back', entity: 'hr_attendance', entityId: e.userId, after: { day: dayNow, back: when.toISOString(), overstayMins, device: device.code } })
    return { ok: true, result: 'BACK', name: e.name, time: nowIST(when).time, distance: d, overstayMins,
      message: overstayMins ? `Welcome back, ${first}: ${overstayMins} min later than your short leave.` : `Welcome back, ${first}: back in time.` }
  }
  const loc = (x: number | null | undefined, max: number) => (typeof x === 'number' && Number.isFinite(x) && Math.abs(x) <= max ? x : null)
  const lat = loc(step.lat, 90), lng = lat == null ? null : loc(step.lng, 180)
  // the tablet keeps the location only: no picture, even from an older tablet page that still sends one (0154)
  void photo
  const r = await recordTap(tx, { userId: e.userId, branchId: e.branchId, source: 'face', expect: action, photoId: null, faceDistance: Math.round(d * 1000) / 1000, deviceId: device.id, at, lat, lng })
  await audit(tx, actor, { action: 'tap', entity: 'hr_attendance', entityId: e.userId, after: { result: r.result, day: r.day, time: r.time, source: 'face', distance: Math.round(d * 1000) / 1000, device: device.code } })
  // learn: a strong, live match that is not a near copy of a look already kept
  if (saved(r.result) && d < LEARN_DISTANCE && looks.every((x) => dist(x, v.descriptor) > 0.12)) {
    const keep = [...(prof.learned ?? []), v.descriptor.map((x) => Math.round(x * 1e6) / 1e6)].slice(-LEARN_KEEP)
    await sys.update(hrFaceProfiles).set({ learned: keep }).where(eq(hrFaceProfiles.userId, e.userId))
  }

  const msg = { IN: `Welcome, ${first}: checked in`, OUT: `Bye, ${first}: checked out`, DONE: `${first}, you have already checked in and out today`, TOO_SOON: `${first}, you were marked less than a minute ago`,
    ALREADY_IN: `${first}, you are already checked in: press Check out when you leave`, NOT_IN: `${first}, you have not checked in today: press Check in`,
    BREAK_OUT: `Bye, ${first}: checked out for your free time. Check in again when you are back`, BREAK_IN: `Welcome back, ${first}: checked in after your free time`,
    ON_BREAK: `${first}, you are out for your free time: press Check in when you are back` }[r.result]
  return { ok: saved(r.result), message: msg, name: e.name, result: r.result, time: r.time, distance: d }
}

// ---- card taps confirmed from the phone ---------------------------------------------------------------------------

/** Metres between two points (haversine). */
export function metres(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6_371_000, rad = (x: number) => (x * Math.PI) / 180
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}

export type PendingConfirm = { side: 'in' | 'out'; time: string; by: string } | null

/** Today's card tap of mine waiting for the phone's confirmation (My HR → Today). */
export async function myPendingConfirm(tx: Tx, actor: Actor): Promise<PendingConfirm> {
  const [r] = await tx.select().from(hrAttendance).where(and(eq(hrAttendance.userId, actor.userId), eq(hrAttendance.day, todayIST())))
  if (!r) return null
  const now = new Date()
  if (r.outConfirmBy && !r.outConfirmedAt && r.outConfirmBy > now && r.checkOut) return { side: 'out', time: r.checkOut, by: r.outConfirmBy.toISOString() }
  if (r.inConfirmBy && !r.inConfirmedAt && r.inConfirmBy > now && r.checkIn) return { side: 'in', time: r.checkIn, by: r.inConfirmBy.toISOString() }
  return null
}

/** The employee confirms today's card tap from their phone: within the time, inside the branch's radius. */
export async function confirmLocation(sys: Tx, actor: Actor, p: { lat: number; lng: number; accuracy?: number | null }) {
  const lat = Number(p.lat), lng = Number(p.lng)
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw new Error('Your phone did not give a location: allow location for this site and try again')
  const [r] = await sys.select().from(hrAttendance).where(and(eq(hrAttendance.userId, actor.userId), eq(hrAttendance.day, todayIST()))).for('update')
  const now = new Date()
  const side = r?.outConfirmBy && !r.outConfirmedAt && r.checkOut ? 'out' : r?.inConfirmBy && !r.inConfirmedAt && r.checkIn ? 'in' : null
  if (!r || !side) throw new Error('Nothing to confirm today')
  const by = side === 'out' ? r.outConfirmBy! : r.inConfirmBy!
  if (by < now) throw new Error('The 15 minutes to confirm have passed: ask HR')
  const rules = await branchRules(sys, r.branchId)
  if (!rules.geo) throw new Error('The branch has no location set: ask HR')
  const m = metres(rules.geo, { lat, lng })
  const slack = Math.min(Math.max(Number(p.accuracy) || 0, 0), 100) // GPS accuracy up to 100 m is forgiven
  if (m > rules.geo.radiusM + slack) {
    await sys.insert(auditLogs).values({ userId: actor.userId, branchId: r.branchId, action: 'confirm_far', entity: 'hr_attendance', entityId: r.id, after: { metres: Math.round(m), radius: rules.geo.radiusM } as never })
    throw new Error(`You are about ${Math.round(m)} m from the branch (it must be within ${rules.geo.radiusM} m). Confirm from inside the branch.`)
  }
  await sys.update(hrAttendance).set(side === 'out' ? { outConfirmedAt: now, outLat: lat, outLng: lng } : { inConfirmedAt: now, inLat: lat, inLng: lng }).where(eq(hrAttendance.id, r.id))
  await sys.insert(auditLogs).values({ userId: actor.userId, branchId: r.branchId, action: 'confirm_location', entity: 'hr_attendance', entityId: r.id, after: { side, metres: Math.round(m) } as never })
  return { side, metres: Math.round(m) }
}

// ---- attendance from the employee's own phone (0154) ---------------------------------------------------------------

const phoneInput = z.object({
  action: z.enum(['in', 'out']),
  /** the face (with the blink): needed only when their face is saved; without one, the picture and the place are enough */
  descriptor: descriptor.nullable().optional(),
  liveness: z.object({ blink: z.boolean().optional(), turn: z.boolean().optional() }).nullable().optional(),
  lat: z.number({ error: 'Your phone did not give a location: allow location for this site and try again' }).finite().min(-90).max(90),
  lng: z.number({ error: 'Your phone did not give a location: allow location for this site and try again' }).finite().min(-180).max(180),
  accuracy: z.number().finite().nullable().optional(),
  /** 0161: Work from Home - check in from home (no branch radius check) */
  wfh: z.boolean().optional(),
  /** 0181: their remark (e.g. travelling); with one they may mark from outside the branch's radius */
  remark: z.string().trim().max(300, 'Remark: at most 300 letters').optional().nullable().transform((v) => v || null),
})
/** needRemark: refused only because they are outside the branch's radius - a remark lets them mark */
export type PhoneTapResult = { ok: boolean; message: string; result?: TapResult['result']; time?: string; metres?: number | null; needRemark?: boolean }

/**
 * Mark attendance from the employee's own login, on any device (dashboard / My HR): only themselves. The picture and
 * the location are required and kept (Staff Attendance shows both); the place must be inside the branch's radius when
 * the branch has it set. No face scan here (quick on any device): HR sees the picture. The branch tablet matches the
 * face (saved there) and keeps the location only.
 */
export async function phoneTap(sys: Tx, actor: Actor, raw: z.input<typeof phoneInput>, photo: { data: Buffer; mime: string } | null): Promise<PhoneTapResult> {
  const v = phoneInput.parse(raw)
  if (!photo || !photo.data.length) return { ok: false, message: 'No picture came from the camera: allow the camera for this site and try again.' }
  if (photo.data.length > 1024 * 1024) return { ok: false, message: 'The picture is too large. Please try again.' }
  let [e] = await sys.select({ userId: hrEmployees.userId, branchId: hrEmployees.branchId, name: users.name, isActive: hrEmployees.isActive, attendanceMode: hrEmployees.attendanceMode })
    .from(hrEmployees).innerJoin(users, eq(users.id, hrEmployees.userId))
    .where(and(eq(hrEmployees.userId, actor.userId), sql`${users.deletedAt} IS NULL AND ${users.isActive}`))
  // super admin without an HR profile: create one on the spot (the trigger needs a branch; a super admin may have none)
  if (!e && actor.role === 'super_admin') {
    await sys.execute(sql`SELECT hr_ensure_employee(${actor.userId}::uuid)`)
    ;[e] = await sys.select({ userId: hrEmployees.userId, branchId: hrEmployees.branchId, name: users.name, isActive: hrEmployees.isActive, attendanceMode: hrEmployees.attendanceMode })
      .from(hrEmployees).innerJoin(users, eq(users.id, hrEmployees.userId))
      .where(and(eq(hrEmployees.userId, actor.userId), sql`${users.deletedAt} IS NULL AND ${users.isActive}`))
  }
  if (!e || !e.isActive) return { ok: false, message: 'You have no active HR profile: ask HR.' }
  const first = e.name.split(' ')[0]
  if (e.attendanceMode === 'card') return { ok: false, message: `${first}, you mark attendance with your card: tap it on the reader.` }
  const [prof] = await sys.select({ d: hrFaceProfiles.descriptors, learned: hrFaceProfiles.learned }).from(hrFaceProfiles).where(eq(hrFaceProfiles.userId, e.userId))
  let d: number | null = null
  // from their own login the picture and the place are what is kept (no face scan); face numbers sent anyway are checked
  if (prof && v.descriptor && v.liveness?.blink === true) d = Math.min(...[...prof.d, ...(prof.learned ?? [])].map((x) => dist(x, v.descriptor!)))
  if (d !== null && d >= MATCH_DISTANCE) {
    await sys.insert(auditLogs).values({ userId: actor.userId, branchId: e.branchId, action: 'face_mismatch', entity: 'hr_attendance', entityId: e.userId, after: { distance: Math.round(d * 1000) / 1000, via: 'phone' } as never })
    return { ok: false, message: 'Your face did not match. Look straight at the camera in good light and try again, or ask HR.' }
  }
  // WFH check-in: the day may already be marked wfh (skip radius for check-out too)
  const needWfhCheck = !!v.wfh || v.action === 'out'
  const [curRec] = needWfhCheck ? await sys.select({ wfh: hrAttendance.wfh }).from(hrAttendance).where(and(eq(hrAttendance.userId, e.userId), eq(hrAttendance.day, todayIST()))) : [undefined]
  const isWfh = !!v.wfh || !!curRec?.wfh
  // the place: inside the branch's radius when it is set (GPS accuracy up to 100 m forgiven); WFH skips this
  const rules = await branchRules(sys, e.branchId)
  let m: number | null = null
  if (rules.geo && !isWfh) {
    m = metres(rules.geo, { lat: v.lat, lng: v.lng })
    const slack = Math.min(Math.max(Number(v.accuracy) || 0, 0), 100)
    // away from the branch (travelling, a client visit...): allowed with a remark saying why; the place is kept
    if (m > rules.geo.radiusM + slack && (!v.remark || v.remark.length < 3)) {
      await sys.insert(auditLogs).values({ userId: actor.userId, branchId: e.branchId, action: 'phone_far', entity: 'hr_attendance', entityId: e.userId, after: { metres: Math.round(m), radius: rules.geo.radiusM } as never })
      return { ok: false, needRemark: true, message: `You are about ${Math.round(m)} m from the branch (it must be within ${rules.geo.radiusM} m). Away from the branch (travelling, a visit)? Write a remark saying why, then try again.` }
    }
  }
  if (v.wfh && v.action !== 'in') return { ok: false, message: 'Work from Home is for check-in only.' }
  const r = await recordTap(sys, { userId: e.userId, branchId: e.branchId, source: 'phone', expect: v.action, faceDistance: d === null ? null : Math.round(d * 1000) / 1000, lat: v.lat, lng: v.lng, remark: v.remark })
  // the picture is kept only with a check-in / check-out that was saved (pictures are never deleted, so not before)
  if (saved(r.result)) {
    const photoId = randomUUID()
    await sys.insert(hrAttendancePhotos).values({ id: photoId, userId: e.userId, branchId: e.branchId, mime: photo.mime === 'image/webp' ? 'image/webp' : 'image/jpeg', data: photo.data })
    const photoSet = r.result === 'IN' ? { inPhotoId: photoId } : r.result === 'OUT' ? { outPhotoId: photoId } : r.result === 'BREAK_OUT' ? { breakOutPhotoId: photoId } : { breakInPhotoId: photoId }
    // WFH check-in: mark the day as wfh
    await sys.update(hrAttendance).set(r.result === 'IN' && v.wfh ? { ...photoSet, wfh: true } : photoSet).where(and(eq(hrAttendance.userId, e.userId), eq(hrAttendance.day, r.day)))
  }
  await sys.insert(auditLogs).values({ userId: actor.userId, branchId: e.branchId, action: 'tap', entity: 'hr_attendance', entityId: e.userId,
    after: { result: r.result, day: r.day, time: r.time, source: 'phone', distance: d === null ? null : Math.round(d * 1000) / 1000, metres: m === null ? null : Math.round(m), wfh: v.wfh || undefined, remark: v.remark || undefined } as never })
  const msg = { IN: v.wfh ? `Work from Home: checked in at ${r.time.slice(0, 5)}` : `Checked in at ${r.time.slice(0, 5)}`, OUT: `Checked out at ${r.time.slice(0, 5)}`, DONE: 'You have already checked in and out today', TOO_SOON: 'You were marked less than a minute ago',
    ALREADY_IN: 'You are already checked in: press Check out when you leave', NOT_IN: 'You have not checked in today: press Check in',
    BREAK_OUT: `Checked out for your free time at ${r.time.slice(0, 5)}: check in again when you are back`, BREAK_IN: `Checked in again at ${r.time.slice(0, 5)} after your free time`,
    ON_BREAK: 'You are out for your free time: press Check in when you are back' }[r.result]
  return { ok: saved(r.result), message: msg, result: r.result, time: r.time, metres: isWfh ? null : (m === null ? null : Math.round(m)) }
}

const shortInput = z.object({
  action: z.enum(['out', 'back']),
  lat: z.number({ error: 'Your phone did not give a location: allow location for this site and try again' }).finite().min(-90).max(90),
  lng: z.number({ error: 'Your phone did not give a location: allow location for this site and try again' }).finite().min(-180).max(180),
  accuracy: z.number().finite().nullable().optional(),
})
export type ShortLeaveResult = { ok: boolean; message: string; time?: string; awayMins?: number; overstayMins?: number; hours?: number }

/**
 * Short leave from the employee's own login (My HR / dashboard, 0158): "Short leave" saves the time they go out, "I am
 * back" the time they return, each with the location (inside the branch's radius when it is set). Only after checking
 * in and before checking out, one at a time, while short leave is left this month. The hours are the time actually
 * away (rounded up to 6 minutes) within what was left when they went out; the time away comes off the hours worked,
 * and the time past what was left is deducted. Checking out while out ends it at the check-out.
 */
export async function phoneShortLeave(sys: Tx, actor: Actor, raw: z.input<typeof shortInput>, photo: { data: Buffer; mime: string } | null = null): Promise<ShortLeaveResult> {
  const v = shortInput.parse(raw)
  // back: a fresh picture, as at check-in (0160)
  if (v.action === 'back' && (!photo || !photo.data.length)) return { ok: false, message: 'Take your picture to mark that you are back: allow the camera for this site and try again.' }
  if (photo && photo.data.length > 1024 * 1024) return { ok: false, message: 'The picture is too large. Please try again.' }
  const [e] = await sys.select({ userId: hrEmployees.userId, branchId: hrEmployees.branchId, name: users.name, isActive: hrEmployees.isActive })
    .from(hrEmployees).innerJoin(users, eq(users.id, hrEmployees.userId))
    .where(and(eq(hrEmployees.userId, actor.userId), sql`${users.deletedAt} IS NULL AND ${users.isActive}`))
  if (!e || !e.isActive) return { ok: false, message: 'You have no active HR profile: ask HR.' }
  const rules = await branchRules(sys, e.branchId)
  if (rules.geo) {
    const m = metres(rules.geo, { lat: v.lat, lng: v.lng })
    const slack = Math.min(Math.max(Number(v.accuracy) || 0, 0), 100)
    if (m > rules.geo.radiusM + slack) {
      await sys.insert(auditLogs).values({ userId: actor.userId, branchId: e.branchId, action: 'phone_far', entity: 'hr_short_leave', entityId: e.userId, after: { metres: Math.round(m), radius: rules.geo.radiusM, action: v.action } as never })
      return { ok: false, message: `You are about ${Math.round(m)} m from the branch (it must be within ${rules.geo.radiusM} m). ${v.action === 'out' ? 'Take the short leave' : 'Mark that you are back'} from inside the branch.` }
    }
  }
  const at = new Date()
  const { day, time } = nowIST(at)
  const [rec] = await sys.select({ checkIn: hrAttendance.checkIn, checkOut: hrAttendance.checkOut, inBy: hrAttendance.inConfirmBy, inAt: hrAttendance.inConfirmedAt, outBy: hrAttendance.outConfirmBy, outAt: hrAttendance.outConfirmedAt })
    .from(hrAttendance).where(and(eq(hrAttendance.userId, e.userId), eq(hrAttendance.day, day)))
  const inLive = !!rec?.checkIn && !lapsed(rec.inBy, rec.inAt, at)
  const outLive = inLive && !!rec?.checkOut && !lapsed(rec.outBy, rec.outAt, at)
  const [open] = await sys.select().from(hrShortLeaves).where(and(eq(hrShortLeaves.userId, e.userId), eq(hrShortLeaves.day, day), isNull(hrShortLeaves.backAt)))
  if (v.action === 'out') {
    if (open) return { ok: false, message: 'You are out on a short leave already: press I am back when you return.' }
    if (!inLive) return { ok: false, message: 'Check in first; then take the short leave.' }
    if (outLive) return { ok: false, message: 'You have checked out today.' }
    const { left } = await shortLeaveLeft(sys, e, day)
    if (left < 0.1) return { ok: false, message: 'No short leave left this month: ask HR.' }
    // the hours it may take (all that is left, at most 8): the time actually away replaces it when they are back
    const hours = Math.min(8, left)
    await sys.insert(hrShortLeaves).values({ userId: e.userId, branchId: e.branchId, day, hours, outAt: at, via: 'phone', outLat: v.lat, outLng: v.lng })
    await sys.insert(auditLogs).values({ userId: actor.userId, branchId: e.branchId, action: 'short_leave', entity: 'hr_attendance', entityId: e.userId, after: { day, out: time, left, via: 'phone' } as never })
    const by = nowIST(new Date(at.getTime() + hours * 3_600_000)).time.slice(0, 5)
    return { ok: true, time, hours, message: `Short leave from ${time.slice(0, 5)}. You have ${hours} h left this month: be back by ${by}, then press I am back.` }
  }
  if (!open) return { ok: false, message: 'You are not out on a short leave.' }
  // the picture is kept only with a return that is saved (pictures are never deleted)
  const photoId = randomUUID()
  await sys.insert(hrAttendancePhotos).values({ id: photoId, userId: e.userId, branchId: e.branchId, mime: photo!.mime === 'image/webp' ? 'image/webp' : 'image/jpeg', data: photo!.data })
  const c = (await closeShortLeave(sys, e.userId, day, at, { lat: v.lat, lng: v.lng }, photoId))!
  await sys.insert(auditLogs).values({ userId: actor.userId, branchId: e.branchId, action: 'short_leave_back', entity: 'hr_attendance', entityId: e.userId, after: { day, back: time, awayMins: c.awayMins, hours: c.hours, overstayMins: c.overstayMins, via: 'phone' } as never })
  const away = duration(c.awayMins)
  return { ok: true, time, awayMins: c.awayMins, overstayMins: c.overstayMins, hours: c.hours,
    message: c.overstayMins ? `Back at ${time.slice(0, 5)}: away ${away}, ${duration(c.overstayMins)} more than your short leave left (deducted).` : `Back at ${time.slice(0, 5)}: away ${away}, taken off your hours worked today.` }
}

/** For the "Mark today's attendance" button (My HR, dashboard): is their face saved (at the tablet), and how do they mark. */
export async function phoneAttendanceState(sys: Tx, userId: string): Promise<{ hasFace: boolean; cardOnly: boolean }> {
  const [r] = (await sys.execute<{ face: boolean; mode: string | null }>(sql`
    select exists(select 1 from hr_face_profiles f where f.user_id = ${userId}) as face, (select e.attendance_mode from hr_employees e where e.user_id = ${userId}) as mode`)).rows
  return { hasFace: !!r?.face, cardOnly: r?.mode === 'card' }
}

/** The branch's location for the phone check (Weekly off & holidays tick): latitude, longitude, radius; null clears it. */
export async function saveBranchGeo(tx: Tx, actor: Actor, p: { branchId: string; lat: number | null; lng: number | null; radiusM: number }) {
  assertCan(actor, 'plan', 'staff')
  const branchId = actor.role === 'super_admin' ? p.branchId : actor.branchId
  if (!branchId || !UUID.test(branchId)) throw new Error('Pick a branch')
  const clear = p.lat == null || p.lng == null
  const lat = Number(p.lat), lng = Number(p.lng), radius = Math.round(Number(p.radiusM))
  if (!clear && (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180)) throw new Error('Location: a latitude and longitude, or use this device’s location')
  if (!Number.isInteger(radius) || radius < 30 || radius > 2000) throw new Error('Radius: 30 to 2000 metres')
  const v = { geoLat: clear ? null : lat, geoLng: clear ? null : lng, geoRadiusM: radius, updatedBy: actor.userId, updatedAt: new Date() }
  await tx.insert(hrSettings).values({ branchId, ...v }).onConflictDoUpdate({ target: hrSettings.branchId, set: v })
  await audit(tx, actor, { action: 'update', entity: 'hr_settings', entityId: branchId, after: { geo: clear ? null : { lat, lng }, radiusM: radius } })
}
