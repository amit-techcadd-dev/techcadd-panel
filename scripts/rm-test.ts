// Leads to the RM team (modules/leads/rm.ts) against the real DB, inside ONE transaction that is rolled back.
import { sql } from 'drizzle-orm'
import { db, pool } from '../lib/db/client'
import { branches, users } from '../lib/db/schema'
import { applyTenant, type Actor, type Tx } from '../lib/db/withTenant'
import { createEnquiry, logCall, transitionEnquiry } from '../modules/enquiries/service'
import { assignFromRm, decideReturn, holdLead, leadHistory, listTransferred, requestBack, rmDueAt, rmRules, transferDueIn, transferToRm } from '../modules/leads/rm'
import { teamProgress } from '../modules/reports/team-progress'

class Rollback extends Error {}
let failed = 0
const check = (n: string, ok: boolean, x = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x ? ' - ' + x : ''}`); if (!ok) failed++ }
async function throws(tx: Tx, name: string, fn: () => Promise<unknown>, match: RegExp) {
  await tx.execute(sql`savepoint sp`)
  try { await fn(); check(name, false, 'expected error') } catch (e) { await tx.execute(sql`rollback to savepoint sp`); check(name, match.test(String(e)), String(e).slice(0, 90)) }
}
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000)

async function main() {
  // the due time: day 4 at 12:00 India time, then day 7, then day 10
  const rules = { first: 4, second: 7, last: 10, hour: 12, since: null }
  const added = new Date('2026-11-18T15:30:00+05:30')
  check('day 4 at 12:00 India time', rmDueAt(added, 0, rules)?.toISOString() === new Date('2026-11-21T12:00:00+05:30').toISOString())
  check('after one hold: day 7', rmDueAt(added, 1, rules)?.toISOString() === new Date('2026-11-24T12:00:00+05:30').toISOString())
  check('after two holds: day 10', rmDueAt(added, 2, rules)?.toISOString() === new Date('2026-11-27T12:00:00+05:30').toISOString())
  check('first day 0: never by itself', rmDueAt(added, 0, { ...rules, first: 0 }) === null)
  try {
    await db.transaction(async (tx) => {
      await tx.execute(sql`delete from settings where branch_id is null and key like 'rm.%'`)
      await tx.execute(sql`insert into settings (key, value) values ('rm.since', '"2020-01-01"'), ('rm.first_day', '4'), ('rm.second_day', '7'), ('rm.last_day', '10'), ('rm.hour', '12')`)
      const [a] = await tx.insert(branches).values({ code: 'RM1', name: 'RM Branch' }).returning()
      const [cou] = await tx.insert(users).values({ branchId: a.id, name: 'RM Counselor', email: 'rmc@test.invalid', passwordHash: 'x' }).returning()
      const [tel] = await tx.insert(users).values({ branchId: a.id, name: 'RM Telecaller', email: 'rmt@test.invalid', passwordHash: 'x' }).returning()
      await tx.execute(sql`insert into user_roles (user_id, role) values (${tel.id}, 'telecaller'), (${cou.id}, 'counselor')`)
      const [mgr] = await tx.insert(users).values({ branchId: a.id, name: 'RM Head', email: 'rmh@test.invalid', passwordHash: 'x' }).returning()
      // the branch's RM Team user: what moves lands in their login
      await tx.execute(sql`insert into user_roles (user_id, role) values (${mgr.id}, 'rm_team')`)
      const c: Actor = { userId: cou.id, role: 'counselor', branchId: a.id }
      const m: Actor = { userId: mgr.id, role: 'rm_team', branchId: a.id }
      await applyTenant(tx, c)
      // a call 5 days old (due), one 1 day old (not yet), a lead 5 days old that is dead, one registered-like (joined), one held
      const old = await logCall(tx, c, { person: { firstName: 'Old', phone: '9000000301' }, calledAt: daysAgo(5).toISOString() })
      const fresh = await logCall(tx, c, { person: { firstName: 'Fresh', phone: '9000000302' } })
      const dead = await createEnquiry(tx, c, { person: { firstName: 'Dead', phone: '9000000303' }, lead: { visited: false, callDone: false, addedAt: daysAgo(5).toISOString() } })
      await transitionEnquiry(tx, c, { enquiryId: dead.enquiry.id, to: 'dead', note: 'not interested' })
      const kept = await createEnquiry(tx, c, { person: { firstName: 'Kept', phone: '9000000304' }, lead: { visited: false, callDone: false, addedAt: daysAgo(2).toISOString() } })
      const lead5 = await createEnquiry(tx, c, { person: { firstName: 'Lead5', phone: '9000000305' }, lead: { visited: false, callDone: false, addedAt: daysAgo(5).toISOString() } })

      // the counselor holds "kept" (due in a day or two) twice; a third time is refused
      const h1 = await holdLead(tx, c, { kind: 'enquiry', id: kept.enquiry.id, note: 'Coming Saturday' })
      check('a hold moves it to day 7', !!h1.until && new Date(h1.until) > (rmDueAt(new Date(kept.enquiry.createdAt), 0, await rmRules(tx)) ?? new Date()))
      await holdLead(tx, c, { kind: 'enquiry', id: kept.enquiry.id, note: 'Parents call back' })
      await throws(tx, 'a third hold is refused', () => holdLead(tx, c, { kind: 'enquiry', id: kept.enquiry.id, note: 'again' }), /only 2 times/)
      await throws(tx, 'a hold needs a remark', () => holdLead(tx, c, { kind: 'call', id: fresh.call.id, note: '' }), /why/)

      await tx.execute(sql`reset role`)
      const moved = await transferDueIn(tx)
      await applyTenant(tx, c)
      const rmAt = async (t: 'calls' | 'enquiries', id: string) => (await tx.execute<{ rm_at: string | null; assigned_to: string | null; rm_from: string | null }>(sql`select rm_at::text, assigned_to, rm_from from ${sql.raw(t)} where id = ${id}`)).rows[0]
      check('the 5-day-old call went to the RM team', !!(await rmAt('calls', old.call.id)).rm_at, JSON.stringify(moved))
      check('...taken from the counselor', (await rmAt('calls', old.call.id)).rm_from === cou.id)
      check('the 5-day-old lead went to the RM user’s login', !!(await rmAt('enquiries', lead5.enquiry.id)).rm_at && (await rmAt('enquiries', lead5.enquiry.id)).assigned_to === mgr.id)
      check('...and so did the call', (await rmAt('calls', old.call.id)).assigned_to === mgr.id)
      check('a fresh call stays', !(await rmAt('calls', fresh.call.id)).rm_at)
      check('a dead lead stays', !(await rmAt('enquiries', dead.enquiry.id)).rm_at)
      check('a held lead stays', !(await rmAt('enquiries', kept.enquiry.id)).rm_at)
      await tx.execute(sql`reset role`)
      check('running again moves nothing more', (await transferDueIn(tx)).calls === 0)
      await applyTenant(tx, c)

      // the counselor sends the fresh one now
      await throws(tx, 'sending needs a remark', () => transferToRm(tx, c, { items: [{ kind: 'call', id: fresh.call.id }], note: '' }), /why/)
      await transferToRm(tx, c, { items: [{ kind: 'call', id: fresh.call.id }], note: 'Not picking up' })
      check('sent now with a remark, to the RM user', !!(await rmAt('calls', fresh.call.id)).rm_at && (await rmAt('calls', fresh.call.id)).assigned_to === mgr.id)
      await applyTenant(tx, m)
      const pool = await listTransferred(tx, m, { state: 'pool' })
      check('the RM user sees them as not given out yet', pool.some((x) => x.id === lead5.enquiry.id && x.withId === mgr.id && !x.given))
      await applyTenant(tx, c)

      // the RM team gives the lead to the telecaller; the counselor asks the call back; the RM team gives it back
      await applyTenant(tx, m)
      await throws(tx, 'a counselor cannot give out RM leads', () => assignFromRm(tx, c, { items: [{ kind: 'enquiry', id: lead5.enquiry.id }], userId: tel.id }), /Forbidden/)
      await assignFromRm(tx, m, { items: [{ kind: 'enquiry', id: lead5.enquiry.id }], userId: tel.id, note: 'Call today' })
      check('given to the telecaller', (await rmAt('enquiries', lead5.enquiry.id)).assigned_to === tel.id)
      check('...and then counts as given out', (await listTransferred(tx, m, { state: 'given' })).some((x) => x.id === lead5.enquiry.id && x.given))
      await applyTenant(tx, c)
      await requestBack(tx, c, { kind: 'call', id: old.call.id, note: 'He called me back' })
      await throws(tx, 'asking twice is refused', () => requestBack(tx, c, { kind: 'call', id: old.call.id, note: 'again' }), /Already asked/)
      await applyTenant(tx, m)
      const list = await listTransferred(tx, m, { state: 'requests' })
      check('the request shows for the RM team', list.length === 1 && list[0].request?.note === 'He called me back')
      await throws(tx, 'refusing needs a reason', () => decideReturn(tx, m, { requestId: list[0].request!.id, approve: false }), /why/)
      await decideReturn(tx, m, { requestId: list[0].request!.id, approve: true })
      check('given back to the counselor', (await rmAt('calls', old.call.id)).assigned_to === cou.id)
      const hist = await leadHistory(tx, m, { kind: 'call', id: old.call.id })
      check('the history has the whole story', ['Random call taken', 'Moved to the RM team', 'Asked to get it back', 'Given back'].every((w) => hist.some((h) => h.what.startsWith(w))), hist.map((h) => h.what).join(' | '))
      const lh = await leadHistory(tx, m, { kind: 'enquiry', id: kept.enquiry.id })
      check('holds are in the history with their remarks', lh.filter((h) => h.what.startsWith('Held')).length === 2 && lh.some((h) => h.note === 'Coming Saturday'))

      // only what came on or after the start day (rm.since) moves: an older one stays, however old
      await applyTenant(tx, c)
      const before = await logCall(tx, c, { person: { firstName: 'Before', phone: '9000000306' }, calledAt: daysAgo(8).toISOString() })
      const after = await logCall(tx, c, { person: { firstName: 'After', phone: '9000000307' }, calledAt: daysAgo(5).toISOString() })
      await tx.execute(sql`reset role`)
      await tx.execute(sql`update settings set value = to_jsonb(to_char(now() at time zone 'Asia/Kolkata' - interval '6 days', 'YYYY-MM-DD')) where branch_id is null and key = 'rm.since'`)
      await transferDueIn(tx)
      await applyTenant(tx, c)
      check('a call from before the start day never moves', !(await rmAt('calls', before.call.id)).rm_at)
      check('one from after the start day does', !!(await rmAt('calls', after.call.id)).rm_at)
      await tx.execute(sql`reset role`)
      await tx.execute(sql`delete from user_roles where user_id = ${mgr.id} and role = 'rm_team'`)
      await applyTenant(tx, c)
      const lone = await logCall(tx, c, { person: { firstName: 'Lone', phone: '9000000308' } })
      await transferToRm(tx, c, { items: [{ kind: 'call', id: lone.call.id }], note: 'No answer' })
      check('no RM user in the branch: it waits unassigned', !!(await rmAt('calls', lone.call.id)).rm_at && (await rmAt('calls', lone.call.id)).assigned_to === null)
      throw new Rollback()
    })
  } catch (e) { if (!(e instanceof Rollback)) { console.error(e); failed++ } }
  // team progress reads on its own connection: just check it runs for this month
  const t = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10)
  const tp = await teamProgress({ userId: '00000000-0000-0000-0000-000000000000', role: 'super_admin', branchId: null }, { from: `${t.slice(0, 8)}01`, to: t })
  check('team progress ranks 1, 2, 3…', tp.every((r, i) => r.rank === i + 1), `${tp.length} people`)
  console.log(failed ? `${failed} FAILED` : 'all checks passed (rolled back, DB untouched)')
  await pool.end()
  process.exit(failed ? 1 : 0)
}
main()
