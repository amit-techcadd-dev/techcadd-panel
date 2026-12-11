// Phone notifications for the mobile app, through Expo's push service (https://docs.expo.dev/push-notifications/).
// A phone that signs in registers its push token (app_push_devices). Every 5 minutes the scheduler (pushTick) looks at
// each person with a phone, as that person (their own roles, branch and permissions, as the panel would):
//   - the bell (modules/home/service.ts myAlerts): anything that grew since the last look is sent ("3 tasks given to
//     you", "Leave applications waiting for approval"…); the first look only notes the counts, so nothing old is sent;
//   - attendance: "Mark your attendance" once their shift has started and they are not in (a working day only: not a
//     holiday, weekly off or leave), and "Check out" 15 minutes after their shift ends if they are still checked in;
//   - teaching: in the morning, the classes they take today.
// What each person wants (Settings in the app) is in app_push_state.prefs; reminders go once a day (sent_keys).
// Expo answers DeviceNotRegistered for a phone that uninstalled the app or turned notifications off: its token goes.
import 'server-only'
import { sql } from 'drizzle-orm'
import { actingBranch } from '@/lib/auth/acting'
import { primaryRole } from '@/lib/auth/session'
import { pool } from '@/lib/db/client'
import { withSystem, withTenant, type Actor } from '@/lib/db/withTenant'
import type { PushPrefs } from '@/lib/db/schema'
import { log } from '@/lib/log'
import { loadUserState } from '@/modules/auth/account'
import { myAlerts } from '@/modules/home/service'
import { hasTeachDash, teachingDash } from '@/modules/home/teaching-dash'
import { myHr } from '@/modules/hr/my'

const EXPO_SEND = 'https://exp.host/--/api/v2/push/send'
const TOKEN = /^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]+\]$/
const EVERY_MS = 5 * 60_000

export const DEFAULT_PREFS: Required<PushPrefs> = { alerts: true, attendance: true, classes: true }
/** One notification for a person: `page` is the panel page (module key) the app opens when it is tapped. */
export type PushMsg = { userId: string; title: string; body: string; page?: string }

/** A Postgres array literal (drizzle's sql`` would spread a JS array into a row). */
const pgArr = (a: string[]) => `{${a.map((x) => `"${x.replace(/["\\]/g, '\\$&')}"`).join(',')}}`

export const isPushToken = (t: unknown): t is string => typeof t === 'string' && TOKEN.test(t)

/** This phone now belongs to this person (a phone that changes hands moves to the one signed in now). */
export async function saveDevice(userId: string, token: string, platform: 'android' | 'ios') {
  await withSystem((tx) => tx.execute(sql`insert into app_push_devices (token, user_id, platform) values (${token}, ${userId}, ${platform})
    on conflict (token) do update set user_id = excluded.user_id, platform = excluded.platform, last_seen_at = now()`))
}

/** Signing out on the phone: it stops getting this person's notifications. */
export async function dropDevice(userId: string, token: string) {
  await withSystem((tx) => tx.execute(sql`delete from app_push_devices where token = ${token} and user_id = ${userId}`))
}

export async function getPrefs(userId: string): Promise<Required<PushPrefs>> {
  const r = await withSystem((tx) => tx.execute<{ prefs: PushPrefs | null }>(sql`select prefs from app_push_state where user_id = ${userId}`))
  return { ...DEFAULT_PREFS, ...(r.rows[0]?.prefs ?? {}) }
}

export async function setPrefs(userId: string, p: PushPrefs): Promise<Required<PushPrefs>> {
  const next = { ...(await getPrefs(userId)) }
  for (const k of Object.keys(DEFAULT_PREFS) as (keyof PushPrefs)[]) if (typeof p[k] === 'boolean') next[k] = p[k]!
  await withSystem((tx) => tx.execute(sql`insert into app_push_state (user_id, prefs) values (${userId}, ${JSON.stringify(next)}::jsonb)
    on conflict (user_id) do update set prefs = excluded.prefs, updated_at = now()`))
  return next
}

type Ticket = { status: 'ok' | 'error'; id?: string; message?: string; details?: { error?: string } }

/** Sends the notifications to every phone of each person. Returns how many Expo accepted. */
export async function sendPush(msgs: PushMsg[]): Promise<number> {
  if (!msgs.length) return 0
  const ids = [...new Set(msgs.map((m) => m.userId))]
  const devices = (await withSystem((tx) => tx.execute<{ token: string; user_id: string }>(sql`select token, user_id from app_push_devices where user_id = any(${pgArr(ids)}::uuid[])`))).rows
  const out = msgs.flatMap((m) => devices.filter((d) => d.user_id === m.userId).map((d) => ({
    to: d.token, title: m.title.slice(0, 120), body: m.body.slice(0, 600), data: m.page ? { page: m.page } : {},
    channelId: 'default', priority: 'high' as const, sound: 'default',
  })))
  let accepted = 0
  for (let i = 0; i < out.length; i += 100) {
    const chunk = out.slice(i, i + 100)
    try {
      const res = await fetch(EXPO_SEND, {
        method: 'POST',
        headers: { accept: 'application/json', 'content-type': 'application/json', ...(process.env.EXPO_ACCESS_TOKEN ? { authorization: `Bearer ${process.env.EXPO_ACCESS_TOKEN}` } : {}) },
        body: JSON.stringify(chunk), signal: AbortSignal.timeout(20_000),
      })
      const json = (await res.json().catch(() => null)) as { data?: Ticket[]; errors?: unknown } | null
      if (!res.ok || !json?.data) { log.warn('push.send_failed', { status: res.status, errors: JSON.stringify(json?.errors ?? null).slice(0, 300) }); continue }
      const gone: string[] = []
      json.data.forEach((t, j) => {
        if (t.status === 'ok') accepted++
        else if (t.details?.error === 'DeviceNotRegistered') gone.push(chunk[j].to)
        else log.warn('push.ticket_error', { error: t.details?.error ?? null, message: t.message?.slice(0, 200) ?? null })
      })
      if (gone.length) await withSystem((tx) => tx.execute(sql`delete from app_push_devices where token = any(${pgArr(gone)}::text[])`))
    } catch (e) { log.warn('push.send_failed', { error: e instanceof Error ? e.message : String(e) }) }
  }
  return accepted
}

/** The person as the panel sees them right now (null: no longer signed in-able, a student, or no staff pages). */
async function actorFor(userId: string): Promise<Actor | null> {
  const state = await loadUserState(userId)
  if (!state?.roles.length || !state.isActive || state.deleted || !state.branchActive || state.mustChange) return null
  const role = primaryRole(state.roles)
  if (['student', 'b2b_partner', 'campus_contact', 'attendance_kiosk'].includes(role)) return null
  const { branchId, ownOnly } = actingBranch(state, role, undefined)
  if (role !== 'super_admin' && !branchId && !state.branchFree) return null
  return { userId, role, roles: state.roles, perms: state.perms, branchId, personId: null, ownOnly, onlineBranches: state.onlineBranches }
}

const ist = (d = new Date()) => {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d)
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? '00'
  return { day: `${g('year')}-${g('month')}-${g('day')}`, time: `${g('hour') === '24' ? '00' : g('hour')}:${g('minute')}` }
}
const hm = (t: string) => t.slice(0, 5)
const addMins = (t: string, n: number) => { const [h, m] = hm(t).split(':').map(Number), x = Math.min(23 * 60 + 59, h * 60 + m + n); return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}` }
const t12 = (t: string) => { const [h, m] = hm(t).split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}` }

type Row = { user_id: string; prefs: PushPrefs | null; last_alerts: Record<string, number> | null; sent_day: string | null; sent_keys: string[] | null }

/** What one person should get now, and what to remember for next time. */
async function forPerson(u: Row, now: { day: string; time: string }) {
  const actor = await actorFor(u.user_id)
  if (!actor) return null
  const prefs = { ...DEFAULT_PREFS, ...(u.prefs ?? {}) }
  const sent = u.sent_day === now.day ? [...(u.sent_keys ?? [])] : []
  const msgs: PushMsg[] = []
  let last = u.last_alerts
  await withTenant(actor, async (tx) => {
    // the bell: what grew since the last look (the first look only notes the counts)
    const alerts = await myAlerts(tx, actor).catch(() => null)
    if (alerts) {
      if (prefs.alerts && last) {
        const grown = alerts.filter((a) => a.count > (last?.[a.label] ?? 0))
        if (grown.length === 1) msgs.push({ userId: actor.userId, title: grown[0].label, body: `${grown[0].count} waiting. Tap to open.`, page: grown[0].goTo })
        else if (grown.length > 1) msgs.push({ userId: actor.userId, title: `${grown.length} things need you`, body: grown.map((a) => `${a.label}: ${a.count}`).join('\n'), page: grown[0].goTo })
      }
      last = Object.fromEntries(alerts.map((a) => [a.label, a.count]))
    }
    // attendance: check in once the shift has started, check out 15 min after it ends (working days only)
    if (prefs.attendance && (!sent.includes('in') || !sent.includes('out'))) {
      const m = await myHr(tx, actor).catch(() => null)
      const today = m?.days.find((d) => d.day === m.today)
      if (m?.profile.isActive && today) {
        const shift = today.shift ?? m.profile.shift
        const rec = m.todayRec
        if (!sent.includes('in') && today.type === 'Not In Yet' && !rec?.checkIn && now.time >= hm(shift.start) && now.time < hm(shift.end)) {
          msgs.push({ userId: actor.userId, title: 'Mark your attendance', body: `Your shift started at ${t12(shift.start)} and you have not checked in yet. Tap to check in.`, page: 'My HR' })
          sent.push('in')
        }
        if (!sent.includes('out') && rec?.checkIn && !rec.checkOut && now.time >= addMins(shift.end, 15)) {
          msgs.push({ userId: actor.userId, title: 'Check out for the day', body: `Your shift ended at ${t12(shift.end)} and you are still checked in. Tap to check out.`, page: 'My HR' })
          sent.push('out')
        }
      }
    }
    // teaching: the classes they take today, once in the morning
    if (prefs.classes && !sent.includes('classes') && now.time >= '08:00' && now.time < '20:00' && hasTeachDash(actor)) {
      const td = await teachingDash(tx, actor).catch(() => null)
      const mine = td?.classes.filter((c) => c.mine && !c.holiday) ?? []
      if (td) sent.push('classes')
      if (mine.length) {
        const lines = mine.slice(0, 6).map((c) => `${c.time ? `${c.time} · ` : ''}${c.name} (${c.students})`)
        msgs.push({ userId: actor.userId, title: mine.length === 1 ? 'Your class today' : `Your ${mine.length} classes today`, body: lines.join('\n') + (mine.length > 6 ? `\n+${mine.length - 6} more` : ''), page: 'My Classes' })
      }
    }
  })
  return { msgs, last, sent }
}

let lastRun = 0

/** Called by the scheduler every minute; works every 5 minutes, one server at a time. */
export async function pushTick(at = new Date()) {
  if (Date.now() - lastRun < EVERY_MS) return
  lastRun = Date.now()
  const client = await pool.connect()
  try {
    const lock = (await client.query<{ ok: boolean }>('select pg_try_advisory_lock(hashtext($1)) as ok', ['job:push'])).rows[0]?.ok
    if (!lock) return
    try {
      const now = ist(at)
      const rows = (await withSystem((tx) => tx.execute<Row>(sql`select d.user_id, s.prefs, s.last_alerts, s.sent_day::text as sent_day, s.sent_keys
        from (select distinct user_id from app_push_devices) d left join app_push_state s on s.user_id = d.user_id`))).rows
      const all: PushMsg[] = []
      for (const u of rows) {
        try {
          const r = await forPerson(u, now)
          if (!r) continue
          all.push(...r.msgs)
          await withSystem((tx) => tx.execute(sql`insert into app_push_state (user_id, last_alerts, sent_day, sent_keys)
            values (${u.user_id}, ${r.last ? JSON.stringify(r.last) : null}::jsonb, ${now.day}::date, ${pgArr(r.sent)}::text[])
            on conflict (user_id) do update set last_alerts = excluded.last_alerts, sent_day = excluded.sent_day, sent_keys = excluded.sent_keys, updated_at = now()`))
        } catch (e) { log.warn('push.person_failed', { userId: u.user_id, error: e instanceof Error ? e.message : String(e) }) }
      }
      const n = await sendPush(all)
      if (all.length) log.info('push.sent', { messages: all.length, accepted: n })
    } finally {
      await client.query('select pg_advisory_unlock(hashtext($1))', ['job:push'])
    }
  } finally {
    client.release()
  }
}
