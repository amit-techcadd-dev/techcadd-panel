// Read-only numbers for the dashboard and Reports. Every figure is computed from the source tables/views (P6);
// nothing here is stored. RLS decides what the caller may count; branchId only narrows a super admin's view.
// "All branches" means all ACTIVE branches: a closed or test branch drops out of the totals but stays viewable when picked.
import { withMoney } from '@/modules/reports/money'
import { inBranch as inBranchOf, onDays } from '@/modules/reports/where'
import { sql, type SQL } from 'drizzle-orm'
import { assertCan, can } from '@/lib/auth/permissions'
import type { Actor, Tx } from '@/lib/db/withTenant'
import { NOT_TRANSFERRED_IN } from '@/lib/report-filters'
import { expenseSeries, periodKeys, seesExpenses } from '@/modules/expenses/service'
import { studentListScope } from '@/modules/academics/trainer-board'
import { branchHolds, studentsByStatus, type StatusMoney } from '@/modules/reports/statuses'

export type Delta = { value: number; changePct: number | null } // changePct vs the period before, null when no baseline

/** The dashboard's dates (India time, both days included). No range picked: this month so far. */
export type DashRange = { from: string; to: string; /** everything so far: from the first day anything happened */ all?: boolean }
export type Dashboard = {
  range: DashRange & { days: number; prevFrom: string; prevTo: string; picked: boolean; all: boolean }
  /** false without Reports → "See money": the money in here is 0 and the page hides it */
  money: boolean
  enquiries: Delta & { total: number }
  registrations: Delta & { total: number }
  students: number
  /** courses completed: in the period (and the change against the one before, from the status history), and every one so far */
  completed: Delta & { total: number }
  followUpsDue: number
  feesCollected: Delta & { total: number } // paise
  /** what students still studying owe (paise); discontinued students' unpaid fees are in deadDues, never here */
  pendingDues: number
  deadDues: number // paise
  /** the period's own registrations (registration date in it): still studying, completed, and their fees (paise) - all time = every one */
  cohort: { registrations: number; students: number; completed: number; fees: number; collected: number; pending: number; deadDues: number }
  /** follow-ups of the period: due in it, and (when it reaches today) the overdue ones */
  followUpsSpan: 'today' | 'period'
  /** the period by day (up to 62 days) or by month, oldest first */
  series: { label: string; enquiries: number; registrations: number }[]
  seriesBy: 'day' | 'month'
  byDepartment: { name: string; count: number }[]
  sources: { source: string; enquiries: number; joined: number }[] // in the range
  todaysFollowUps: { enquiryNo: string; name: string; course: string | null; dueDate: string; overdue: boolean }[]
  recentActivity: { who: string; what: string; at: string }[] // in the range
  /** with Expenses → See (and Reports → See money): money in against money out, over the same span as `series` */
  profit: { spent: Delta; netProfit: number; by: 'day' | 'month'; series: { key: string; collected: number; spent: number }[] } | null
}

const pct = (cur: number, prev: number): number | null => (prev > 0 ? Math.round(((cur - prev) / prev) * 1000) / 10 : null)
const ISO = /^\d{4}-\d{2}-\d{2}$/
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10)
const todayIn = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10)
/** A range from the page's ?from / ?to: valid days, from <= to, at most 5 years; null when none or not valid. */
export function dashRange(from?: string | null, to?: string | null, all = false): DashRange | null {
  if (all) { const t = todayIn(); return { from: t, to: t, all: true } }
  if (!from || !to || !ISO.test(from) || !ISO.test(to) || Number.isNaN(Date.parse(from)) || Number.isNaN(Date.parse(to))) return null
  const [a, b] = from <= to ? [from, to] : [to, from]
  return Date.parse(b) - Date.parse(a) > 5 * 366 * 86400000 ? { from: addDays(b, -5 * 365), to: b } : { from: a, to: b }
}

export async function dashboard(tx: Tx, actor: Actor, branchId: string | null, picked: DashRange | null = null): Promise<Dashboard> {
  assertCan(actor, 'read', 'report')
  const b = branchId
  const one = async <T>(q: SQL) => (await tx.execute<T & Record<string, unknown>>(q)).rows
  const today = todayIn()
  const all = !!picked?.all
  const inB = (col?: SQL) => inBranchOf(b, col)
  // all time: from the first enquiry, registration or payment of the scope
  const first = all ? (await one<{ d: string | null }>(sql`select (least(
      (select min(created_at) from enquiries where ${inB()}), (select min(enrollment_date)::timestamp at time zone 'Asia/Kolkata' from registrations where ${inB()}), (select min(paid_at) from v_live_payments where ${inB()})
    ) at time zone 'Asia/Kolkata')::date::text as d`))[0]?.d : null
  const { from, to } = all ? { from: first ?? today, to: today } : picked ?? { from: today.slice(0, 8) + '01', to: today }
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1
  const prevTo = addDays(from, -1), prevFrom = addDays(from, -days)
  const inBranch = inB
  const day = (col: SQL) => sql`(${col} at time zone 'Asia/Kolkata')::date`
  const within = onDays
  // a registration counts on its registration date (back-dated: in that month), not on the day it was typed in
  const regOn = (f: string, t: string) => sql`r.enrollment_date between ${f}::date and ${t}::date`

  const [counts] = await one<{
    enq_total: number; enq_cur: number; enq_prev: number; reg_total: number; reg_cur: number; reg_prev: number; students: number; due: number; done_total: number; done_cur: number; done_prev: number
  }>(sql`
    select
      (select count(*)::int from enquiries where ${inBranch()}) as enq_total,
      (select count(*)::int from enquiries where ${within(sql`created_at`, from, to)} and ${inBranch()}) as enq_cur,
      (select count(*)::int from enquiries where ${within(sql`created_at`, prevFrom, prevTo)} and ${inBranch()}) as enq_prev,
      (select count(*)::int from registrations r where ${inBranch()} and ${NOT_TRANSFERRED_IN}) as reg_total,
      (select count(*)::int from registrations r where ${regOn(from, to)} and ${inBranch()} and ${NOT_TRANSFERRED_IN}) as reg_cur,
      (select count(*)::int from registrations r where ${regOn(prevFrom, prevTo)} and ${inBranch()} and ${NOT_TRANSFERRED_IN}) as reg_prev,
      (select count(*)::int from registrations where status = 'active' and ${inBranch()}) as students,
      (select count(*)::int from registrations where status = 'completed' and ${inBranch()}) as done_total,
      (select count(distinct ev.registration_id)::int from registration_events ev join registrations r on r.id = ev.registration_id
        where ev.to_status = 'completed' and ev.from_status is distinct from ev.to_status and ${within(sql`ev.at`, from, to)} and ${inBranch(sql`r.branch_id`)}) as done_cur,
      (select count(distinct ev.registration_id)::int from registration_events ev join registrations r on r.id = ev.registration_id
        where ev.to_status = 'completed' and ev.from_status is distinct from ev.to_status and ${within(sql`ev.at`, prevFrom, prevTo)} and ${inBranch(sql`r.branch_id`)}) as done_prev,
      (select count(*)::int from enquiries e where ${to >= today ? sql`e.next_follow_up <= ${to}::date` : sql`e.next_follow_up between ${from}::date and ${to}::date`} and e.status not in ('joined', 'dead') and ${inBranch(sql`e.branch_id`)}) as due`)

  // collected = payments that stand (a reversed one is not money in), on the day they were PAID (India time)
  // pending: what students still studying owe; dead: what discontinued students left unpaid (never mixed into pending)
  const [money] = await one<{ total: number; cur: number; prev: number; pending: number; dead: number }>(sql`
    with owed as (select coalesce(sum(v.balance) filter (where v.balance > 0 and r.status <> 'discontinued'), 0)::bigint as pending,
        coalesce(sum(v.balance) filter (where v.balance > 0 and r.status = 'discontinued'), 0)::bigint as dead
      from v_fee_balance v join registrations r on r.id = v.registration_id where ${inBranch(sql`v.branch_id`)})
    select
      coalesce(sum(amount), 0)::bigint as total,
      coalesce(sum(amount) filter (where ${within(sql`paid_at`, from, to)}), 0)::bigint as cur,
      coalesce(sum(amount) filter (where ${within(sql`paid_at`, prevFrom, prevTo)}), 0)::bigint as prev,
      (select pending from owed) as pending, (select dead from owed) as dead
    from v_live_payments where ${inBranch()}`)

  // the trend: the period, by day (up to 62 days) or by month
  const seriesBy: 'day' | 'month' = days <= 62 ? 'day' : 'month'
  const [sFrom, sTo] = [from, to]
  const unit = seriesBy
  // by month: the whole of the first and the last month, as their bars say
  const spanFrom = seriesBy === 'month' ? `${sFrom.slice(0, 7)}-01` : sFrom
  const spanTo = seriesBy === 'month' ? new Date(Date.UTC(Number(sTo.slice(0, 4)), Number(sTo.slice(5, 7)), 0)).toISOString().slice(0, 10) : sTo
  const series = await one<{ label: string; enquiries: number; registrations: number }>(sql`
    with e as (select date_trunc(${unit}, ${day(sql`e.created_at`)}::timestamp) as k, count(*)::int as n from enquiries e
        where ${within(sql`e.created_at`, spanFrom, spanTo)} and ${inBranch(sql`e.branch_id`)} group by 1),
      g as (select date_trunc(${unit}, r.enrollment_date::timestamp) as k, count(*)::int as n from registrations r
        where ${regOn(spanFrom, spanTo)} and ${inBranch(sql`r.branch_id`)} and ${NOT_TRANSFERRED_IN} group by 1)
    select to_char(m, ${seriesBy === 'day' ? 'DD Mon' : days > 366 ? 'Mon YY' : 'Mon'}) as label, coalesce(e.n, 0) as enquiries, coalesce(g.n, 0) as registrations
    from generate_series(date_trunc(${unit}, ${sFrom}::date::timestamp), date_trunc(${unit}, ${sTo}::date::timestamp), ${'1 ' + unit}::interval) m
      left join e on e.k = m left join g on g.k = m order by m`)

  // the period's registrations by department (all time: every registration)
  const byDepartment = await one<{ name: string; count: number }>(sql`
    select d.name, count(*)::int as count from registrations r join departments d on d.id = r.department_id
    where ${regOn(from, to)} and ${inBranch(sql`r.branch_id`)} and ${NOT_TRANSFERRED_IN} group by d.name order by count desc, d.name`)

  // the period's own registrations: how many still study, completed, and their fees
  const [co] = await one<{ regs: number; students: number; completed: number; fees: number; paid: number; pending: number; dead: number }>(sql`
    select count(*)::int as regs, count(*) filter (where r.status = 'active')::int as students, count(*) filter (where r.status = 'completed')::int as completed,
      coalesce(sum(v.charged - v.discounted), 0)::bigint as fees, coalesce(sum(v.paid), 0)::bigint as paid,
      coalesce(sum(v.balance) filter (where v.balance > 0 and r.status <> 'discontinued'), 0)::bigint as pending,
      coalesce(sum(v.balance) filter (where v.balance > 0 and r.status = 'discontinued'), 0)::bigint as dead
    from registrations r join v_fee_balance v on v.registration_id = r.id
    where ${regOn(from, to)} and ${inBranch(sql`r.branch_id`)} and ${NOT_TRANSFERRED_IN}`)

  // follow-ups: a period reaching today = due by its last day, overdue included; a past period = those dated in it
  const reachesToday = to >= today
  const fuWhere = reachesToday ? sql`e.next_follow_up <= ${to}::date` : sql`e.next_follow_up between ${from}::date and ${to}::date`

  const sources = await one<{ source: string; enquiries: number; joined: number }>(sql`
    select coalesce(l.value, 'Not given') as source, count(*)::int as enquiries, count(*) filter (where e.status = 'joined')::int as joined
    from enquiries e left join lookups l on l.id = e.source_id where ${within(sql`e.created_at`, from, to)} and ${inBranch(sql`e.branch_id`)}
    group by l.value order by enquiries desc limit 6`)

  const followUps = await one<{ enquiry_no: string; name: string; course: string | null; due: string; overdue: boolean }>(sql`
    select e.enquiry_no, trim(p.first_name || ' ' || coalesce(p.last_name, '')) as name, coalesce(c.title, d.name) as course,
      e.next_follow_up::text as due, e.next_follow_up < current_date as overdue
    from enquiries e join persons p on p.id = e.person_id left join courses c on c.id = e.course_id left join departments d on d.id = e.department_id
    where ${fuWhere} and e.status not in ('joined', 'dead') and ${inBranch(sql`e.branch_id`)}
    order by e.next_follow_up, e.created_at limit 6`)

  const activity = await one<{ who: string | null; action: string; entity: string; at: string }>(sql`
    select u.name as who, a.action, a.entity, a.at::text as at
    from audit_logs a left join users u on u.id = a.user_id
    where a.action <> 'login' and (${b}::uuid is null or a.branch_id = ${b}) and ${within(sql`a.at`, from, to)} order by a.at desc limit 8`)

  const n = (v: unknown) => Number(v ?? 0)
  // money out: the expenses of the period (and the period before), and per day / month next to the money collected
  let profit: Dashboard['profit'] = null
  if (seesExpenses(actor)) {
    const sp = await expenseSeries(tx, actor, { from: prevFrom, to, branchId: b, by: 'day' })
    const sum = (f: string, t: string) => [...sp].filter(([k]) => k >= f && k <= t).reduce((a, [, v]) => a + v, 0)
    const cur = sum(from, to), prev = sum(prevFrom, prevTo)
    const bySpent = await expenseSeries(tx, actor, { from: sFrom, to: sTo, branchId: b, by: seriesBy })
    const fmt = seriesBy === 'day' ? 'YYYY-MM-DD' : 'YYYY-MM'
    const col = await one<{ k: string; n: number }>(sql`
      select to_char(${day(sql`paid_at`)}, ${fmt}) as k, sum(amount)::bigint as n from v_live_payments
      where ${within(sql`paid_at`, sFrom, sTo)} and ${inBranch()} group by 1`)
    const colMap = new Map(col.map((c) => [c.k, n(c.n)]))
    profit = {
      spent: { value: cur, changePct: pct(cur, prev) }, netProfit: n(money.cur) - cur, by: seriesBy,
      series: periodKeys(sFrom, sTo, seriesBy).map((k) => ({ key: k, collected: colMap.get(k) ?? 0, spent: bySpent.get(k) ?? 0 })),
    }
  }
  return withMoney(actor, {
    profit,
    range: { from, to, days, prevFrom, prevTo, picked: !!picked, all },
    cohort: { registrations: n(co?.regs), students: n(co?.students), completed: n(co?.completed), fees: n(co?.fees), collected: n(co?.paid), pending: n(co?.pending), deadDues: n(co?.dead) },
    followUpsSpan: from === to && to === today ? 'today' : 'period',
    enquiries: { total: n(counts.enq_total), value: n(counts.enq_cur), changePct: pct(n(counts.enq_cur), n(counts.enq_prev)) },
    registrations: { total: n(counts.reg_total), value: n(counts.reg_cur), changePct: pct(n(counts.reg_cur), n(counts.reg_prev)) },
    students: n(counts.students),
    completed: { total: n(counts.done_total), value: n(counts.done_cur), changePct: pct(n(counts.done_cur), n(counts.done_prev)) },
    followUpsDue: n(counts.due),
    feesCollected: { total: n(money.total), value: n(money.cur), changePct: pct(n(money.cur), n(money.prev)) },
    pendingDues: n(money.pending),
    deadDues: n(money.dead),
    series: series.map((s) => ({ label: s.label, enquiries: n(s.enquiries), registrations: n(s.registrations) })),
    seriesBy,
    byDepartment: byDepartment.map((d) => ({ name: d.name, count: n(d.count) })),
    sources: sources.map((x) => ({ source: x.source, enquiries: n(x.enquiries), joined: n(x.joined) })),
    todaysFollowUps: followUps.map((f) => ({ enquiryNo: f.enquiry_no, name: f.name, course: f.course, dueDate: f.due, overdue: f.overdue })),
    // who did what: only for whoever may see the logs
    recentActivity: !can(actor, 'read', 'audit') ? [] : activity.map((a) => ({ who: a.who ?? 'System', what: `${a.action.replace(/_/g, ' ')} ${a.entity.replace(/_/g, ' ')}`, at: a.at })),
  })
}

export type Reports = {
  money: boolean
  dues: { bucket: string; count: number; amount: number }[] // paise
  funnel: { enquiries: number; demo: number; joined: number; registered: number; dead: number }
  branches: { code: string; name: string; enquiries: number; registrations: number; collected: number; pending: number; onHold: number; discontinued: number; lost: number; completed: number }[]
  sources: { source: string; enquiries: number; joined: number }[]
  /** every student by their status today, with course fees, collected and still due (paise) */
  statuses: StatusMoney[]
}

export async function reports(tx: Tx, actor: Actor, branchId: string | null): Promise<Reports> {
  assertCan(actor, 'read', 'report')
  const b = branchId
  const rows = async <T>(q: ReturnType<typeof sql>) => (await tx.execute<T & Record<string, unknown>>(q)).rows
  const n = (v: unknown) => Number(v ?? 0)

  const dues = await rows<{ bucket: string; count: number; amount: number }>(sql`
    select bucket, count(*)::int as count, sum(amount)::bigint as amount from v_dues
    -- dues of students still studying (active / on hold), as on the Fees page
    where (${b}::uuid is null and branch_id in (select id from branches where is_active) or branch_id = ${b}) and registration_id in (select id from registrations where status in ('active', 'on_hold')) group by bucket`)
  const order = ['upcoming', '0-15', '16-30', '30+']

  const [f] = await rows<{ enquiries: number; demo: number; joined: number; registered: number; dead: number }>(sql`
    select count(*)::int as enquiries,
      count(*) filter (where exists (select 1 from enquiry_events v where v.enquiry_id = e.id and v.to_status = 'demo'))::int as demo,
      count(*) filter (where status = 'joined')::int as joined,
      count(*) filter (where exists (select 1 from registrations r where r.enquiry_id = e.id))::int as registered,
      count(*) filter (where status = 'dead')::int as dead
    from enquiries e where (${b}::uuid is null and e.branch_id in (select id from branches where is_active) or e.branch_id = ${b})`)

  const statuses = await studentsByStatus(tx, b)
  const holds = await branchHolds(tx, b)
  const branches = await rows<{ id: string; code: string; name: string; enquiries: number; registrations: number; collected: number; pending: number }>(sql`
    -- each table read once and grouped (four sub-queries a branch read every fee balance once per branch)
    with e as (select branch_id, count(*)::int as n from enquiries group by 1),
      g as (select r.branch_id, count(*)::int as n from registrations r where ${NOT_TRANSFERRED_IN} group by 1),
      p as (select branch_id, sum(amount)::bigint as n from v_live_payments group by 1),
      o as (select v.branch_id, sum(v.balance)::bigint as n from v_fee_balance v join registrations r on r.id = v.registration_id where v.balance > 0 and r.status <> 'discontinued' group by 1)
    select br.id, br.code, br.name, coalesce(e.n, 0) as enquiries, coalesce(g.n, 0) as registrations, coalesce(p.n, 0)::bigint as collected, coalesce(o.n, 0)::bigint as pending
    from branches br left join e on e.branch_id = br.id left join g on g.branch_id = br.id left join p on p.branch_id = br.id left join o on o.branch_id = br.id
    where br.is_active and (${b}::uuid is null or br.id = ${b}) order by br.name`)

  const sources = await rows<{ source: string; enquiries: number; joined: number }>(sql`
    select coalesce(l.value, 'Unknown') as source, count(*)::int as enquiries, count(*) filter (where e.status = 'joined')::int as joined
    from enquiries e left join lookups l on l.id = e.source_id where (${b}::uuid is null and e.branch_id in (select id from branches where is_active) or e.branch_id = ${b})
    group by l.value order by enquiries desc`)

  return withMoney(actor, {
    dues: order.map((k) => { const r = dues.find((d) => d.bucket === k); return { bucket: k, count: n(r?.count), amount: n(r?.amount) } }),
    funnel: { enquiries: n(f.enquiries), demo: n(f.demo), joined: n(f.joined), registered: n(f.registered), dead: n(f.dead) },
    branches: branches.map((r) => ({ code: r.code, name: r.name, enquiries: n(r.enquiries), registrations: n(r.registrations), collected: n(r.collected), pending: n(r.pending),
      onHold: holds.get(r.id)?.onHold ?? 0, discontinued: holds.get(r.id)?.discontinued ?? 0, lost: holds.get(r.id)?.lost ?? 0, completed: holds.get(r.id)?.completed ?? 0 })),
    statuses,
    sources: sources.map((s) => ({ source: s.source, enquiries: n(s.enquiries), joined: n(s.joined) })),
  })
}

export type Summaries = {
  enquiries: { total: number; new: number; followUp: number; joined: number }
  registrations: { total: number; active: number; onHold: number; toConvert: number }
  /** pending: owed by students still studying; dead: left unpaid by discontinued students (deadRegistrations of them) */
  fees: { collected: number; pending: number; dead: number; deadRegistrations: number; overdue: number; registrations: number }
  calls: { total: number; converted: number }
  students: { total: number; eligible: number; awaiting: number; issued: number }
}

/**
 * Headline counters for the list screens: counted over the WHOLE branch (a list only holds one page). Each screen shows
 * one group, so ask for that one: summaryOf(tx, actor, 'students'). Working out the others as well (every fee balance,
 * every student's attendance and syllabus) made each list wait a second or more for numbers it never showed.
 */
export async function summaryOf<K extends keyof Summaries>(tx: Tx, actor: Actor, group: K): Promise<Summaries[K]> {
  return (await SUMMARY[group](tx, actor)) as Summaries[K]
}

/** Every group, one after the other (the performance check and tests). */
export async function summaries(tx: Tx, actor: Actor): Promise<Summaries> {
  return {
    enquiries: await summaryOf(tx, actor, 'enquiries'), registrations: await summaryOf(tx, actor, 'registrations'), fees: await summaryOf(tx, actor, 'fees'),
    calls: await summaryOf(tx, actor, 'calls'), students: await summaryOf(tx, actor, 'students'),
  }
}

const row1 = async (tx: Tx, q: SQL) => (await tx.execute<Record<string, number>>(q)).rows[0]
const num = (v: unknown) => Number(v ?? 0)
// head office working in one branch: that branch's leads and calls (as the lists below the cards)
const inWorkingBranch = (actor: Actor, col: SQL) => {
  const wb = actor.role === 'super_admin' ? actor.branchId ?? null : null
  return sql`(${wb}::uuid is null or ${col} = ${wb}::uuid)`
}

const SUMMARY: { [K in keyof Summaries]: (tx: Tx, actor: Actor) => Promise<Summaries[K]> } = {
  async enquiries(tx, actor) {
    const e = await row1(tx, sql`select count(*)::int as total, count(*) filter (where status = 'new')::int as "new",
      count(*) filter (where status = 'follow_up')::int as follow_up, count(*) filter (where status = 'joined')::int as joined from enquiries where ${inWorkingBranch(actor, sql`branch_id`)}`)
    return { total: num(e.total), new: num(e.new), followUp: num(e.follow_up), joined: num(e.joined) }
  },
  async registrations(tx, actor) {
    const r = await row1(tx, sql`select count(*)::int as total, count(*) filter (where status = 'active')::int as active,
      count(*) filter (where status = 'on_hold')::int as on_hold from registrations where app_branch() is null or branch_id = app_branch()`)
    const conv = await row1(tx, sql`select count(*)::int as n from enquiries e where ${inWorkingBranch(actor, sql`e.branch_id`)} and e.status <> 'dead' and not exists (select 1 from registrations r where r.enquiry_id = e.id)`)
    return { total: num(r.total), active: num(r.active), onHold: num(r.on_hold), toConvert: num(conv.n) }
  },
  async fees(tx, actor) {
    // money only for whoever sees fees
    if (!can(actor, 'read', 'fee')) return { collected: 0, pending: 0, dead: 0, deadRegistrations: 0, overdue: 0, registrations: 0 }
    const f = await row1(tx, sql`select coalesce(sum(amount), 0)::bigint as collected from v_live_payments where app_branch() is null or branch_id = app_branch()`)
    // pending: what students still studying owe; dead: what discontinued students left unpaid (not expected to come in)
    const f2 = await row1(tx, sql`select coalesce(sum(v.balance) filter (where v.balance > 0 and r.status <> 'discontinued'), 0)::bigint as pending,
        coalesce(sum(v.balance) filter (where v.balance > 0 and r.status = 'discontinued'), 0)::bigint as dead,
        count(*) filter (where v.balance > 0 and r.status = 'discontinued')::int as dead_regs, count(*)::int as regs
      from v_fee_balance v join registrations r on r.id = v.registration_id where app_branch() is null or v.branch_id = app_branch()`)
    const od = await row1(tx, sql`select count(*)::int as n from v_dues where (app_branch() is null or branch_id = app_branch()) and days_overdue > 0 and registration_id in (select id from registrations where status in ('active', 'on_hold'))`)
    return { collected: num(f.collected), pending: num(f2.pending), dead: num(f2.dead), deadRegistrations: num(f2.dead_regs), overdue: num(od.n), registrations: num(f2.regs) }
  },
  async calls(tx, actor) {
    const c = await row1(tx, sql`select count(*)::int as total, count(*) filter (where enquiry_id is not null)::int as converted from calls where ${inWorkingBranch(actor, sql`branch_id`)}`)
    return { total: num(c.total), converted: num(c.converted) }
  },
  async students(tx, actor) {
    const t = await row1(tx, sql`select count(*)::int as n from registrations r where ${studentListScope(actor)}`)
    // ready for the certificate: the student's attendance, syllabus and fees are worked out only for those without one
    const st = await row1(tx, sql`select count(*)::int as eligible
      from v_certificate_eligibility e join registrations r on r.id = e.registration_id where ${studentListScope(actor)}
        and r.status in ('active', 'completed') and e.fee_balance <= 0 and e.sessions_total > 0
        and e.attendance_pct >= e.min_attendance_pct and e.capstone_ok and e.course_ended and e.syllabus_done
        and not exists (select 1 from certificates c where c.registration_id = r.id and not c.is_revoked)`)
    // requests and certificates of the students this person sees (the same students as the list)
    const aw = await row1(tx, sql`select count(*)::int as n from certificate_requests q join registrations r on r.id = q.registration_id where q.status = 'pending' and ${studentListScope(actor)}
      and not exists (select 1 from certificates c where c.registration_id = q.registration_id and not c.is_revoked)`)
    const iss = await row1(tx, sql`select count(*)::int as n from certificates x join registrations r on r.id = x.registration_id where not x.is_revoked and ${studentListScope(actor)}`)
    return { total: num(t.n), eligible: num(st.eligible), awaiting: num(aw.n), issued: num(iss.n) }
  },
}
