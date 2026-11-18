// Leads to the RM team. The RM team = whoever may hand out leads to telecallers ("Hand out leads", lead:assign).
//   - A random call or lead still with the person who took it (never handed out by Lead Distribution) goes to the RM
//     team by itself at the hour set (12:00) on day 4 after it came (Settings → Rules). The counselor may hold it:
//     the first hold keeps it to day 7, the second to day 10; then it goes. Registered, dead and not-joined ones stay.
//   - A counselor may send one now ("Transfer to RM"), and ask for one back after it went; the RM team says yes or no.
//   - It goes to the RM Team user of its branch (the role "RM Team"; with several, the one with the fewest open RM leads),
//     in their own login (My leads, Transferred Leads), who gives it to a telecaller. A branch with no RM Team user:
//     it waits unassigned for the branch manager / head office (anyone who may hand out leads).
// Every step (moved, held, asked back, returned, given to) is kept in lead_handovers with its remark.
// Only calls and leads that came on or after settings rm.since (15 Nov 2026) move by themselves; older ones never do.
import { sql, type SQL } from 'drizzle-orm'
import { z } from 'zod'
import { audit } from '@/lib/audit'
import { assertCan, can } from '@/lib/auth/permissions'
import { withSystem, type Actor, type Tx } from '@/lib/db/withTenant'
import { log } from '@/lib/log'

export type RmRules = { first: number; second: number; last: number; hour: number; since: string | null }
export type LeadKind = 'call' | 'enquiry'

/** Settings → Rules (first day 0 = nothing moves by itself). */
export async function rmRules(tx: Tx): Promise<RmRules> {
  const rows = (await tx.execute<{ key: string; value: unknown }>(sql`select key, value from settings where branch_id is null and key like 'rm.%'`)).rows
  const v = (k: string, d: number) => { const r = rows.find((x) => x.key === k); return r ? Number(r.value) : d }
  const first = v('rm.first_day', 4), second = Math.max(first, v('rm.second_day', 7)), last = Math.max(second, v('rm.last_day', 10))
  const since = rows.find((x) => x.key === 'rm.since')?.value
  return { first, second, last, hour: v('rm.hour', 12), since: typeof since === 'string' ? since : null }
}

const IST = 'Asia/Kolkata'
const pad = (n: number) => String(n).padStart(2, '0')
/** When a record added on `added` (any time that day, India) goes, after `holds` holds: day N at the hour, India time. */
export function rmDueAt(added: Date, holds: number, r: RmRules): Date | null {
  if (!r.first) return null
  const d = holds <= 0 ? r.first : holds === 1 ? r.second : r.last
  const ist = new Date(added.getTime() + 5.5 * 3600_000)
  const day = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) + (d - 1) * 86_400_000
  return new Date(day + r.hour * 3600_000 - 5.5 * 3600_000)
}
export const MAX_HOLDS = 2

/** What the lists show about a record and the RM team: when it goes, or that it went. */
export type RmState = { rmAt: string | null; holds: number; dueAt: string | null; canHold: boolean }

/** For a list row: still with its person and moving by itself → when; already with the RM team → when it went. */
export function rmStateOf(r: RmRules, row: { added: Date; rmAt: string | Date | null; holds: number; handedOut: boolean; open: boolean }): RmState {
  const rmAt = row.rmAt ? new Date(row.rmAt).toISOString() : null
  const since = r.since ? new Date(`${r.since}T00:00:00+05:30`) : null
  const moving = !rmAt && !row.handedOut && row.open && (!since || row.added >= since)
  const due = moving ? rmDueAt(row.added, row.holds, r) : null
  return { rmAt, holds: row.holds, dueAt: due?.toISOString() ?? null, canHold: !!due && row.holds < MAX_HOLDS && due.getTime() > Date.now() }
}

// ---- what can move, per table ----------------------------------------------------------------------------------

const ENQ_OPEN = sql`e.status not in ('joined', 'not_joined', 'dead') and not exists (select 1 from registrations r where r.enquiry_id = e.id and r.deleted_at is null)`
const CALL_OPEN = sql`k.enquiry_id is null and coalesce(k.status, '') <> 'Dead lead' and not exists (select 1 from registrations r where r.person_id = k.person_id and r.deleted_at is null and r.created_at >= k.called_at)`
const dayOf = (col: SQL) => sql`(${col} at time zone ${IST})::date`
/** The moment it goes: day N (by its holds) at the hour, India time. */
const dueSql = (added: SQL, holds: SQL, r: RmRules) =>
  sql`((${dayOf(added)} + (case ${holds} when 0 then ${r.first}::int when 1 then ${r.second}::int else ${r.last}::int end - 1)) + make_interval(hours => ${r.hour}::int)) at time zone ${IST}`

/**
 * The scheduler's step (every minute): moves every record whose time has come. Safe on several servers at once
 * (rows being moved elsewhere are skipped). Returns how many moved.
 */
export const transferDueLeads = () => withSystem((tx) => transferDueIn(tx))

/** The same, inside a transaction already open (tests). */
export async function transferDueIn(tx: Tx): Promise<{ calls: number; enquiries: number }> {
  {
    const r = await rmRules(tx)
    if (!r.first) return { calls: 0, enquiries: 0 }
    const since = r.since ?? '2100-01-01'
    const enq = (await tx.execute<{ id: string; branch_id: string; owner: string | null }>(sql`
      with due as (
        select e.id, coalesce(e.assigned_to, e.created_by) as owner from enquiries e
        where e.rm_at is null and e.assigned_at is null and ${ENQ_OPEN} and ${dayOf(sql`e.created_at`)} >= ${since}::date
          and ${dueSql(sql`e.created_at`, sql`e.hold_count`, r)} <= now()
        order by e.created_at limit 500 for update skip locked
      )
      update enquiries e set rm_at = now(), rm_from = due.owner, assigned_to = null, updated_at = now() from due where e.id = due.id
      returning e.id, e.branch_id, due.owner`)).rows
    const calls = (await tx.execute<{ id: string; branch_id: string; owner: string | null }>(sql`
      with due as (
        select k.id, coalesce(k.assigned_to, k.received_by) as owner from calls k
        where k.rm_at is null and k.assigned_at is null and ${CALL_OPEN} and ${dayOf(sql`k.called_at`)} >= ${since}::date
          and ${dueSql(sql`k.called_at`, sql`k.hold_count`, r)} <= now()
        order by k.called_at limit 500 for update skip locked
      )
      update calls k set rm_at = now(), rm_from = due.owner, assigned_to = null from due where k.id = due.id
      returning k.id, k.branch_id, due.owner`)).rows
    const note = 'Not closed in time: moved to the RM team by itself'
    for (const x of enq) await handover(tx, { kind: 'enquiry', id: x.id, branchId: x.branch_id, action: 'transfer_auto', from: x.owner, to: await toRmUser(tx, 'enquiry', x.id, x.branch_id), by: null, note })
    for (const x of calls) await handover(tx, { kind: 'call', id: x.id, branchId: x.branch_id, action: 'transfer_auto', from: x.owner, to: await toRmUser(tx, 'call', x.id, x.branch_id), by: null, note })
    if (enq.length || calls.length) log.info('rm.transfer', { enquiries: enq.length, calls: calls.length })
    return { calls: calls.length, enquiries: enq.length }
  }
}

/** Puts a record just moved to the RM team in its branch's RM Team user's hands (their login); null when the branch has none. */
async function toRmUser(tx: Tx, kind: LeadKind, id: string, branchId: string): Promise<string | null> {
  const rm = (await tx.execute<{ id: string | null }>(sql`select app_rm_user_for(${branchId}::uuid) as id`)).rows[0]?.id ?? null
  if (rm) await tx.execute(kind === 'enquiry'
    ? sql`update enquiries set assigned_to = ${rm}, assigned_at = now(), updated_at = now() where id = ${id}`
    : sql`update calls set assigned_to = ${rm}, assigned_at = now() where id = ${id}`)
  return rm
}

type Handover = { kind: LeadKind; id: string; branchId: string; action: 'transfer_auto' | 'transfer_manual' | 'hold' | 'return_request' | 'returned' | 'assigned'; from?: string | null; to?: string | null; by: string | null; note?: string | null; status?: 'pending' | null }
async function handover(tx: Tx, h: Handover) {
  await tx.execute(sql`insert into lead_handovers (branch_id, call_id, enquiry_id, action, from_user, to_user, by_user, note, status)
    values (${h.branchId}, ${h.kind === 'call' ? h.id : null}, ${h.kind === 'enquiry' ? h.id : null}, ${h.action}, ${h.from ?? null}, ${h.to ?? null}, ${h.by}, ${h.note ?? null}, ${h.status ?? null})`)
  // a lead's own history (its timeline) shows it too
  if (h.kind === 'enquiry') {
    const words = { transfer_auto: 'Moved to the RM team (not closed in time)', transfer_manual: 'Sent to the RM team', hold: 'Held: stays with the counselor a few more days', return_request: 'Asked the RM team to get it back', returned: 'Given back by the RM team', assigned: 'Given to a telecaller by the RM team' }[h.action]
    const who = h.to ? (await tx.execute<{ name: string }>(sql`select name from users where id = ${h.to}`)).rows[0]?.name : null
    await tx.execute(sql`insert into enquiry_events (enquiry_id, branch_id, by_user, from_status, to_status, note)
      select e.id, e.branch_id, ${h.by}, e.status, e.status, ${[words + (who ? `: ${who}` : ''), h.note].filter(Boolean).join('\n')} from enquiries e where e.id = ${h.id}`)
  }
}

// ---- counselor: send now, hold, ask back ------------------------------------------------------------------------

const ref = z.object({ kind: z.enum(['call', 'enquiry']), id: z.string().uuid() })
const note = (min: number, what: string) => z.string().trim().min(min, what).max(1000)
const canWork = (actor: Actor, kind: LeadKind) => (kind === 'call' ? can(actor, 'update', 'call') : can(actor, 'update', 'enquiry'))

type Rec = { id: string; branch_id: string; owner: string | null; rm_at: string | null; rm_from: string | null; hold_count: number; added: string; assigned_at: string | null; open: boolean; assigned_to: string | null }
async function record(tx: Tx, kind: LeadKind, id: string): Promise<Rec> {
  const [r] = (kind === 'enquiry'
    ? await tx.execute<Rec>(sql`select e.id, e.branch_id, coalesce(e.assigned_to, e.created_by) as owner, e.rm_at::text, e.rm_from, e.hold_count, e.created_at::text as added, e.assigned_at::text, e.assigned_to, (${ENQ_OPEN}) as open from enquiries e where e.id = ${id} for update`)
    : await tx.execute<Rec>(sql`select k.id, k.branch_id, coalesce(k.assigned_to, k.received_by) as owner, k.rm_at::text, k.rm_from, k.hold_count, k.called_at::text as added, k.assigned_at::text, k.assigned_to, (${CALL_OPEN}) as open from calls k where k.id = ${id} for update`)).rows
  if (!r) throw new Error(kind === 'call' ? 'Call not found' : 'Lead not found')
  return r
}

/** Sends records to the RM team now (the "Transfer to RM" button), with why. */
export async function transferToRm(tx: Tx, actor: Actor, raw: { items: { kind: LeadKind; id: string }[]; note: string }) {
  const v = z.object({ items: z.array(ref).min(1, 'Choose at least one').max(200), note: note(3, 'Say why it goes to the RM team') }).parse(raw)
  let moved = 0
  for (const it of v.items) {
    if (!canWork(actor, it.kind)) throw new Error('Forbidden: you cannot change these leads')
    const r = await record(tx, it.kind, it.id)
    if (r.rm_at) continue
    if (!r.open) throw new Error('A registered, dead or not-joined lead is not sent to the RM team')
    if (it.kind === 'enquiry') await tx.execute(sql`update enquiries set rm_at = now(), rm_from = ${r.owner}, assigned_to = null, updated_at = now() where id = ${r.id}`)
    else await tx.execute(sql`update calls set rm_at = now(), rm_from = ${r.owner}, assigned_to = null where id = ${r.id}`)
    await handover(tx, { kind: it.kind, id: r.id, branchId: r.branch_id, action: 'transfer_manual', from: r.owner, to: await toRmUser(tx, it.kind, r.id, r.branch_id), by: actor.userId, note: v.note })
    moved++
  }
  await audit(tx, actor, { action: 'rm_transfer', entity: 'lead', after: { items: v.items, note: v.note } })
  return { moved }
}

/** The counselor keeps it a few more days (twice at most), with why. */
export async function holdLead(tx: Tx, actor: Actor, raw: { kind: LeadKind; id: string; note: string }) {
  const v = ref.extend({ note: note(3, 'Say why you are keeping it') }).parse(raw)
  if (!canWork(actor, v.kind)) throw new Error('Forbidden: you cannot change this lead')
  const r = await record(tx, v.kind, v.id)
  const rules = await rmRules(tx)
  const st = rmStateOf(rules, { added: new Date(r.added), rmAt: r.rm_at, holds: r.hold_count, handedOut: !!r.assigned_at, open: r.open })
  if (st.rmAt) throw new Error('It is already with the RM team: ask for it back instead')
  if (!st.dueAt) throw new Error('This lead does not go to the RM team by itself')
  if (!st.canHold) throw new Error(`It can be held only ${MAX_HOLDS} times`)
  await tx.execute(v.kind === 'enquiry' ? sql`update enquiries set hold_count = hold_count + 1, updated_at = now() where id = ${r.id}` : sql`update calls set hold_count = hold_count + 1 where id = ${r.id}`)
  await handover(tx, { kind: v.kind, id: r.id, branchId: r.branch_id, action: 'hold', from: r.owner, by: actor.userId, note: v.note })
  return { until: rmDueAt(new Date(r.added), r.hold_count + 1, rules)?.toISOString() ?? null }
}

/** After it went: the person it was taken from asks the RM team to give it back. */
export async function requestBack(tx: Tx, actor: Actor, raw: { kind: LeadKind; id: string; note: string }) {
  const v = ref.extend({ note: note(3, 'Say why you want it back') }).parse(raw)
  const r = await record(tx, v.kind, v.id)
  if (!r.rm_at) throw new Error('It is not with the RM team')
  if (r.rm_from !== actor.userId) throw new Error('Only the person it was moved from can ask for it back')
  const [open] = (await tx.execute(sql`select 1 from lead_handovers where ${v.kind === 'call' ? sql`call_id` : sql`enquiry_id`} = ${r.id} and status = 'pending'`)).rows
  if (open) throw new Error('Already asked: the RM team has not answered yet')
  await handover(tx, { kind: v.kind, id: r.id, branchId: r.branch_id, action: 'return_request', from: null, to: actor.userId, by: actor.userId, note: v.note, status: 'pending' })
}

// ---- RM team: give to a telecaller, answer requests --------------------------------------------------------------

/** The RM team gives records to someone who works leads (a telecaller), or back to the counselor. */
export async function assignFromRm(tx: Tx, actor: Actor, raw: { items: { kind: LeadKind; id: string }[]; userId: string; note?: string | null }) {
  assertCan(actor, 'assign', 'lead')
  const v = z.object({ items: z.array(ref).min(1).max(500), userId: z.string().uuid('Choose who gets it'), note: z.string().trim().max(1000).optional().nullable() }).parse(raw)
  const [u] = (await tx.execute<{ ok: boolean }>(sql`select exists (select 1 from users u join user_roles ur on ur.user_id = u.id join roles ro on ro.key = ur.role
    where u.id = ${v.userId} and u.is_active and u.deleted_at is null and ('lead:read' = any(ro.permissions) or ro.kind = 'super')) as ok`)).rows
  if (!u?.ok) throw new Error('Choose an active person who works leads')
  for (const it of v.items) {
    const r = await record(tx, it.kind, it.id)
    if (!r.rm_at) throw new Error('Only leads with the RM team are given out here (others: Lead Distribution)')
    await tx.execute(it.kind === 'enquiry'
      ? sql`update enquiries set assigned_to = ${v.userId}, assigned_at = now(), updated_at = now() where id = ${r.id}`
      : sql`update calls set assigned_to = ${v.userId}, assigned_at = now() where id = ${r.id}`)
    await handover(tx, { kind: it.kind, id: r.id, branchId: r.branch_id, action: 'assigned', from: r.assigned_to, to: v.userId, by: actor.userId, note: v.note ?? null })
  }
  await audit(tx, actor, { action: 'rm_assign', entity: 'lead', after: { items: v.items.length, to: v.userId } })
}

/** The RM team answers a request to get a lead back: yes gives it to the person who asked. */
export async function decideReturn(tx: Tx, actor: Actor, raw: { requestId: string; approve: boolean; note?: string | null }) {
  assertCan(actor, 'assign', 'lead')
  const v = z.object({ requestId: z.string().uuid(), approve: z.boolean(), note: z.string().trim().max(1000).optional().nullable() }).parse(raw)
  const [q] = (await tx.execute<{ id: string; call_id: string | null; enquiry_id: string | null; branch_id: string; to_user: string; status: string }>(sql`
    select id, call_id, enquiry_id, branch_id, to_user, status from lead_handovers where id = ${v.requestId} for update`)).rows
  if (!q || q.status !== 'pending') throw new Error('This request was already answered')
  if (!v.approve && !(v.note ?? '').length) throw new Error('Say why it is not given back')
  await tx.execute(sql`update lead_handovers set status = ${v.approve ? 'approved' : 'rejected'}, decided_by = ${actor.userId}, decided_at = now(), decision_note = ${v.note ?? null} where id = ${q.id}`)
  if (v.approve) {
    const kind: LeadKind = q.call_id ? 'call' : 'enquiry'
    const id = (q.call_id ?? q.enquiry_id)!
    await tx.execute(kind === 'enquiry'
      ? sql`update enquiries set assigned_to = ${q.to_user}, assigned_at = now(), updated_at = now() where id = ${id}`
      : sql`update calls set assigned_to = ${q.to_user}, assigned_at = now() where id = ${id}`)
    await handover(tx, { kind, id, branchId: q.branch_id, action: 'returned', to: q.to_user, by: actor.userId, note: v.note ?? null })
  }
}

// ---- Transferred Leads page --------------------------------------------------------------------------------------

export type TransferredRow = {
  kind: LeadKind; id: string; ref: string | null; name: string; phone: string | null; course: string | null; branch: string
  rmAt: string; how: 'auto' | 'manual' | null; from: string | null; fromId: string | null; withName: string | null; withId: string | null
  /** given to a telecaller (or back to the counselor) by the RM team; false = still with the RM team (its RM user, or nobody yet) */
  given: boolean
  status: string | null; nextFollowUp: string | null; remark: string | null; registered: boolean
  request: { id: string; by: string | null; byId: string; note: string | null; at: string } | null
}

/** Everything that went to the RM team (head office: every branch, or the working one; a branch: its own, by the database). */
export async function listTransferred(tx: Tx, actor: Actor, opts: { state?: string; q?: string } = {}): Promise<TransferredRow[]> {
  if (!can(actor, 'read', 'enquiry') && !can(actor, 'read', 'call') && !can(actor, 'read', 'lead')) throw new Error('Forbidden: read lead')
  const wb = actor.role === 'super_admin' ? actor.branchId ?? null : null
  const st = opts.state ?? 'all'
  const like = opts.q?.trim() ? `%${opts.q.trim().replace(/[%_\\]/g, (c) => `\\${c}`)}%` : null
  const rows = (await tx.execute<Record<string, never>>(sql`
    with x as (
      select 'enquiry' as kind, e.id, e.enquiry_no as ref, e.person_id, e.branch_id, e.rm_at, e.rm_from, e.assigned_to, e.status::text as status,
        e.next_follow_up::text as next_follow_up, e.call_remark as remark, coalesce(co.title, d.name) as course,
        (e.status = 'joined' or exists (select 1 from registrations r where r.enquiry_id = e.id and r.deleted_at is null)) as registered
      from enquiries e left join courses co on co.id = e.course_id left join departments d on d.id = e.department_id where e.rm_at is not null
      union all
      select 'call', k.id, null, k.person_id, k.branch_id, k.rm_at, k.rm_from, k.assigned_to, k.status, k.follow_up_date::text, coalesce(k.call_remark, k.remarks),
        coalesce(co.title, d.name), (k.enquiry_id is not null and exists (select 1 from registrations r where r.enquiry_id = k.enquiry_id and r.deleted_at is null))
      from calls k left join courses co on co.id = k.course_id left join departments d on d.id = k.department_id where k.rm_at is not null
    )
    select x.*, trim(p.first_name || ' ' || coalesce(p.last_name, '')) as name, p.phone, b.name as branch, uf.name as from_name, ua.name as with_name,
      (select h.action from lead_handovers h where (h.call_id = x.id or h.enquiry_id = x.id) and h.action in ('transfer_auto', 'transfer_manual') order by h.created_at desc limit 1) as how,
      rq.id as rq_id, rq.note as rq_note, rq.created_at::text as rq_at, rq.to_user as rq_by_id, urq.name as rq_by,
      exists (select 1 from lead_handovers g where (g.call_id = x.id or g.enquiry_id = x.id) and g.action in ('assigned', 'returned') and g.created_at >= x.rm_at) as given
    from x join persons p on p.id = x.person_id join branches b on b.id = x.branch_id
      left join users uf on uf.id = x.rm_from left join users ua on ua.id = x.assigned_to
      left join lateral (select h.* from lead_handovers h where (h.call_id = x.id or h.enquiry_id = x.id) and h.status = 'pending' order by h.created_at desc limit 1) rq on true
      left join users urq on urq.id = rq.to_user
    where (${wb}::uuid is null or x.branch_id = ${wb}::uuid)
      and (${st} = 'all' or (${st} = 'pool' and not exists (select 1 from lead_handovers g where (g.call_id = x.id or g.enquiry_id = x.id) and g.action in ('assigned', 'returned') and g.created_at >= x.rm_at))
        or (${st} = 'given' and exists (select 1 from lead_handovers g where (g.call_id = x.id or g.enquiry_id = x.id) and g.action in ('assigned', 'returned') and g.created_at >= x.rm_at))
        or (${st} = 'requests' and rq.id is not null) or (${st} = 'mine' and (x.rm_from = ${actor.userId} or x.assigned_to = ${actor.userId})))
      and (${like}::text is null or p.first_name ilike ${like} or p.last_name ilike ${like} or p.phone ilike ${like} or x.ref ilike ${like})
    order by (rq.id is null), x.rm_at desc limit 500`)).rows
  return rows.map((r: Record<string, never>): TransferredRow => ({
    kind: r.kind, id: r.id, ref: r.ref, name: r.name, phone: r.phone, course: r.course, branch: r.branch,
    rmAt: new Date(r.rm_at).toISOString(), how: r.how === 'transfer_auto' ? 'auto' : r.how === 'transfer_manual' ? 'manual' : null,
    from: r.from_name, fromId: r.rm_from, withName: r.with_name, withId: r.assigned_to, given: !!r.given, status: r.status, nextFollowUp: r.next_follow_up, remark: r.remark, registered: !!r.registered,
    request: r.rq_id ? { id: r.rq_id, by: r.rq_by, byId: r.rq_by_id, note: r.rq_note, at: new Date(r.rq_at).toISOString() } : null,
  }))
}

export type HistoryItem = { at: string; what: string; by: string | null; note: string | null }

/** One record's whole story: added, every call and follow-up, every move between people, with the remarks. */
export async function leadHistory(tx: Tx, actor: Actor, raw: { kind: LeadKind; id: string }): Promise<HistoryItem[]> {
  const v = ref.parse(raw)
  if (!can(actor, 'read', 'enquiry') && !can(actor, 'read', 'call') && !can(actor, 'read', 'lead')) throw new Error('Forbidden: read lead')
  const ACT: Record<string, string> = { transfer_auto: 'Moved to the RM team (not closed in time)', transfer_manual: 'Sent to the RM team', hold: 'Held by the counselor', return_request: 'Asked to get it back', returned: 'Given back by the RM team', assigned: 'Given to' }
  const hand = (await tx.execute<{ at: string; action: string; by: string | null; to: string | null; from: string | null; note: string | null; status: string | null; decision: string | null }>(sql`
    select h.created_at::text as at, h.action, ub.name as by, ut.name as to, uf.name as from, h.note, h.status, h.decision_note as decision
    from lead_handovers h left join users ub on ub.id = h.by_user left join users ut on ut.id = h.to_user left join users uf on uf.id = h.from_user
    where ${v.kind === 'call' ? sql`h.call_id` : sql`h.enquiry_id`} = ${v.id}`)).rows
  const out: HistoryItem[] = hand.map((h) => ({
    at: new Date(h.at).toISOString(),
    what: `${ACT[h.action] ?? h.action}${h.action === 'assigned' && h.to ? ` ${h.to}` : ''}${h.from && h.action.startsWith('transfer') ? ` (from ${h.from})` : ''}${h.to && h.action.startsWith('transfer') ? `: with ${h.to} (RM)` : ''}${h.status === 'pending' ? ' · waiting for the RM team' : h.status === 'approved' ? ' · given back' : h.status === 'rejected' ? ' · refused' : ''}`,
    by: h.by ?? (h.action === 'transfer_auto' ? 'Panel' : null), note: [h.note, h.decision && `RM team: ${h.decision}`].filter(Boolean).join('\n') || null,
  }))
  if (v.kind === 'call') {
    const [c] = (await tx.execute<{ at: string; by: string | null; status: string | null; remark: string | null }>(sql`
      select k.called_at::text as at, u.name as by, k.status, coalesce(k.call_remark, k.remarks) as remark from calls k left join users u on u.id = k.received_by where k.id = ${v.id}`)).rows
    if (c) out.push({ at: new Date(c.at).toISOString(), what: 'Random call taken', by: c.by, note: c.remark })
    for (const f of (await tx.execute<{ at: string; by: string | null; status: string | null; remark: string | null; next: string | null }>(sql`
      select f.called_at::text as at, u.name as by, f.status, concat_ws(E'\n', f.call_remark, f.remarks) as remark, f.next_follow_up::text as next
      from call_followups f left join users u on u.id = f.by_user where f.call_id = ${v.id}`)).rows)
      out.push({ at: new Date(f.at).toISOString(), what: `Follow-up call${f.status ? `: ${f.status}` : ''}${f.next ? ` · next ${f.next}` : ''}`, by: f.by, note: f.remark || null })
  } else {
    for (const e of (await tx.execute<{ at: string; by: string | null; from: string | null; to: string; note: string | null; next: string | null }>(sql`
      select ev.at::text, u.name as by, ev.from_status::text as from, ev.to_status::text as to, ev.note, ev.follow_up_date::text as next
      from enquiry_events ev left join users u on u.id = ev.by_user where ev.enquiry_id = ${v.id}`)).rows) {
      // the handovers are listed from their own table above
      if (e.note && /^(Moved to the RM team|Sent to the RM team|Held:|Asked the RM team|Given back by the RM team|Given to a telecaller)/.test(e.note)) continue
      out.push({ at: new Date(e.at).toISOString(), what: !e.from ? 'Lead added' : e.from !== e.to ? `Status: ${e.from.replace('_', ' ')} → ${e.to.replace('_', ' ')}` : `Follow-up${e.next ? ` · next ${e.next}` : ''}`, by: e.by, note: e.note })
    }
  }
  return out.sort((a, b) => b.at.localeCompare(a.at))
}

/** Pending "give it back" requests (the RM team's bell). */
export async function pendingReturns(tx: Tx, actor: Actor) {
  if (!can(actor, 'assign', 'lead')) return 0
  const wb = actor.role === 'super_admin' ? actor.branchId ?? null : null
  const [r] = (await tx.execute<{ n: number }>(sql`select count(*)::int as n from lead_handovers where status = 'pending' and (${wb}::uuid is null or branch_id = ${wb}::uuid)`)).rows
  return r?.n ?? 0
}
