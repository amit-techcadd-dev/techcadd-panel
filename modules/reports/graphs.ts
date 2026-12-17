// Graphs: the admissions work over a period, drawn day by day (or month by month for long periods), plus where the
// leads came from, how far they got, which courses they asked for, and who did the work. Days are India days (IST).
// RLS decides which rows count; branchId only narrows head office.
import { withMoney } from '@/modules/reports/money'
import { inBranch as inBranchOf, onDays } from '@/modules/reports/where'
import { sql, type SQL } from 'drizzle-orm'
import { assertCan } from '@/lib/auth/permissions'
import type { Actor, Tx } from '@/lib/db/withTenant'
import { NOT_TRANSFERRED_IN } from '@/lib/report-filters'
import { expenseByBranch, expenseSeries, seesExpenses } from '@/modules/expenses/service'
import { holdGraphs, type HoldGraphs } from '@/modules/reports/statuses'

export type GraphPoint = { key: string; calls: number; leads: number; visits: number; registrations: number; collected: number
  /** students discontinued that day / month (from the status history, as in the Hold and discontinued section) */
  discontinued: number
  /** courses completed that day / month (from the status history) */
  completed: number
}
export type Ranked = { name: string; count: number; extra?: number }
export type Graphs = {
  /** false without Reports → "See money": the money in here is 0 and the page hides it */
  money: boolean
  from: string; to: string; by: 'day' | 'month'
  series: GraphPoint[]
  totals: Omit<GraphPoint, 'key'>
  funnel: { leads: number; visited: number; demo: number; registered: number; dead: number }
  sources: Ranked[] // leads per source; extra = how many of them registered
  courses: Ranked[] // leads per course asked for; extra = registrations for that course
  staff: { name: string; calls: number; visits: number; registrations: number }[]
  branches: { name: string; leads: number; registrations: number; collected: number }[]
  months: { key: string; leads: number; registrations: number; collected: number }[] // the last 12 months to the period's end
  regCourses: { name: string; count: number; fee: number }[] // registrations in the period per course, with the fees agreed
  departments: { name: string; count: number }[] // registrations per department
  statuses: { name: string; count: number }[] // the period's leads by where they stand now
  modes: { name: string; count: number; total: number }[] // money by mode of payment
  holds: HoldGraphs // students put on hold / discontinued / resumed, and the money behind them
  /** with Expenses → See: money out next to money in, per point of `series`, per month of `months` and per branch */
  profit: { spent: number; netProfit: number; series: number[]; months: number[]; branches: number[]; headOffice: number } | null
}

export async function graphs(tx: Tx, actor: Actor, q: { from: string; to: string; branchId: string | null }): Promise<Graphs> {
  assertCan(actor, 'read', 'report')
  const b = q.branchId
  const rows = async <T>(query: SQL) => (await tx.execute<T & Record<string, unknown>>(query)).rows
  const n = (v: unknown) => Number(v ?? 0)
  const inBranch = (col: string) => inBranchOf(b, sql.raw(col))
  const ist = (col: string) => sql.raw(`(${col} at time zone 'Asia/Kolkata')::date`)
  const on = (col: string) => onDays(sql.raw(col), q.from, q.to) // a moment, on the period's days
  const between = (expr: SQL) => sql`${expr} between ${q.from}::date and ${q.to}::date`

  // Up to ~3 months: one point a day; longer: one a month.
  const spanDays = (Date.parse(q.to) - Date.parse(q.from)) / 86400000 + 1
  const by: 'day' | 'month' = spanDays > 92 ? 'month' : 'day'
  const bucket = (expr: SQL) => (by === 'day' ? sql`to_char(${expr}, 'YYYY-MM-DD')` : sql`to_char(${expr}, 'YYYY-MM')`)

  const visitAt = 'coalesce(e.visited_at, e.created_at)'
  // one transaction runs one query at a time, so these go in turn
  const calls = await rows<{ k: string; n: number }>(sql`select ${bucket(ist('c.called_at'))} as k, count(*)::int as n from calls c where ${inBranch('c.branch_id')} and ${on('c.called_at')} group by 1`)
  const leads = await rows<{ k: string; n: number }>(sql`select ${bucket(ist('e.created_at'))} as k, count(*)::int as n from enquiries e where ${inBranch('e.branch_id')} and ${on('e.created_at')} group by 1`)
  const visits = await rows<{ k: string; n: number }>(sql`select ${bucket(ist(visitAt))} as k, count(*)::int as n from enquiries e where ${inBranch('e.branch_id')} and e.visited and ${on(visitAt)} group by 1`)
  const regs = await rows<{ k: string; n: number }>(sql`select ${bucket(sql`r.enrollment_date`)} as k, count(*)::int as n from registrations r where ${inBranch('r.branch_id')} and ${between(sql`r.enrollment_date`)} and ${NOT_TRANSFERRED_IN} group by 1`)
  const money = await rows<{ k: string; n: number }>(sql`select ${bucket(ist('p.paid_at'))} as k, sum(p.amount)::bigint as n from v_live_payments p where ${inBranch('p.branch_id')} and ${on('p.paid_at')} group by 1`)
  const done = await rows<{ k: string; n: number }>(sql`select ${bucket(ist('ev.at'))} as k, count(distinct ev.registration_id)::int as n from registration_events ev join registrations r on r.id = ev.registration_id
    where ev.to_status = 'completed' and ev.from_status is distinct from ev.to_status and ${inBranch('r.branch_id')} and ${on('ev.at')} group by 1`)

  // every day/month of the period, zero-filled, so the lines do not skip quiet days
  const keys: string[] = []
  const cur = new Date(`${q.from}T00:00:00Z`), end = new Date(`${q.to}T00:00:00Z`)
  if (by === 'month') cur.setUTCDate(1)
  while (cur <= end) {
    keys.push(by === 'day' ? cur.toISOString().slice(0, 10) : cur.toISOString().slice(0, 7))
    if (by === 'day') cur.setUTCDate(cur.getUTCDate() + 1); else cur.setUTCMonth(cur.getUTCMonth() + 1)
  }
  const map = (list: { k: string; n: number }[]) => new Map(list.map((r) => [r.k, n(r.n)]))
  const [mc, ml, mv, mr, mm, md] = [map(calls), map(leads), map(visits), map(regs), map(money), map(done)]
  const series = keys.map((k) => ({ key: k, calls: mc.get(k) ?? 0, leads: ml.get(k) ?? 0, visits: mv.get(k) ?? 0, registrations: mr.get(k) ?? 0, collected: mm.get(k) ?? 0, discontinued: 0, completed: md.get(k) ?? 0 }))
  const totals = series.reduce((t, s) => ({ calls: t.calls + s.calls, leads: t.leads + s.leads, visits: t.visits + s.visits, registrations: t.registrations + s.registrations, collected: t.collected + s.collected, discontinued: 0, completed: t.completed + s.completed }), { calls: 0, leads: 0, visits: 0, registrations: 0, collected: 0, discontinued: 0, completed: 0 })

  // the leads that came in during the period, and how far each one got (to today)
  const [f] = await rows<{ leads: number; visited: number; demo: number; registered: number; dead: number }>(sql`
    select count(*)::int as leads, count(*) filter (where e.visited)::int as visited,
      count(*) filter (where exists (select 1 from enquiry_events v where v.enquiry_id = e.id and v.to_status = 'demo'))::int as demo,
      count(*) filter (where exists (select 1 from registrations r where r.enquiry_id = e.id))::int as registered,
      count(*) filter (where e.status = 'dead')::int as dead
    from enquiries e where ${inBranch('e.branch_id')} and ${on('e.created_at')}`)

  const sources = await rows<{ name: string; count: number; extra: number }>(sql`
    select coalesce(l.value, 'Not recorded') as name, count(*)::int as count, count(*) filter (where exists (select 1 from registrations r where r.enquiry_id = e.id))::int as extra
    from enquiries e left join lookups l on l.id = e.source_id where ${inBranch('e.branch_id')} and ${on('e.created_at')}
    group by 1 order by count desc limit 10`)
  const courses = await rows<{ name: string; count: number; extra: number }>(sql`
    select coalesce(co.title, 'Not chosen yet') as name, count(*)::int as count, count(*) filter (where exists (select 1 from registrations r where r.enquiry_id = e.id))::int as extra
    from enquiries e left join courses co on co.id = e.course_id where ${inBranch('e.branch_id')} and ${on('e.created_at')}
    group by 1 order by count desc limit 10`)
  const staff = await rows<{ name: string; calls: number; visits: number; registrations: number }>(sql`
    with k as (
      select c.received_by as uid, count(*) as calls, 0 as visits, 0 as regs from calls c where ${inBranch('c.branch_id')} and ${on('c.called_at')} group by 1
      union all select f.by_user, count(*), 0, 0 from call_followups f where ${inBranch('f.branch_id')} and ${on('f.called_at')} group by 1
      union all select e.assigned_to, 0, count(*), 0 from enquiries e where e.visited and ${inBranch('e.branch_id')} and ${on(visitAt)} group by 1
      union all select r.created_by, 0, 0, count(*) from registrations r where ${inBranch('r.branch_id')} and ${between(sql`r.enrollment_date`)} and ${NOT_TRANSFERRED_IN} group by 1
    ), t as (select uid, sum(calls)::int as calls, sum(visits)::int as visits, sum(regs)::int as registrations from k group by 1)
    select u.name, t.calls, t.visits, t.registrations from t join users u on u.id = t.uid where u.deleted_at is null and u.is_active`)
  const branches = await rows<{ name: string; leads: number; registrations: number; collected: number }>(sql`
    with e as (select e.branch_id, count(*)::int as n from enquiries e where ${on('e.created_at')} group by 1),
      g as (select r.branch_id, count(*)::int as n from registrations r where ${between(sql`r.enrollment_date`)} and ${NOT_TRANSFERRED_IN} group by 1),
      m as (select p.branch_id, sum(p.amount)::bigint as n from v_live_payments p where ${on('p.paid_at')} group by 1)
    select br.name, coalesce(e.n, 0) as leads, coalesce(g.n, 0) as registrations, coalesce(m.n, 0) as collected
    from branches br left join e on e.branch_id = br.id left join g on g.branch_id = br.id left join m on m.branch_id = br.id
    where br.is_active ${b ? sql`and br.id = ${b}::uuid` : sql``} order by br.name`)

  // the 12 months that end with the period's last month, whole months
  const [y, mo] = [Number(q.to.slice(0, 4)), Number(q.to.slice(5, 7))]
  const iso = (d: number) => new Date(d).toISOString().slice(0, 10)
  const yearFrom = iso(Date.UTC(y, mo - 12, 1)), yearTo = iso(Date.UTC(y, mo, 0))
  const months = await rows<{ k: string; leads: number; registrations: number; collected: number }>(sql`
    with m as (select to_char(g, 'YYYY-MM') as k from generate_series(date_trunc('month', ${q.to}::date) - interval '11 months', date_trunc('month', ${q.to}::date), interval '1 month') g),
      e as (select to_char(${ist('e.created_at')}, 'YYYY-MM') as k, count(*)::int as n from enquiries e where ${inBranch('e.branch_id')} and ${onDays(sql`e.created_at`, yearFrom, yearTo)} group by 1),
      g as (select to_char(r.enrollment_date, 'YYYY-MM') as k, count(*)::int as n from registrations r where ${inBranch('r.branch_id')} and r.enrollment_date between ${yearFrom}::date and ${yearTo}::date and ${NOT_TRANSFERRED_IN} group by 1),
      c as (select to_char(${ist('p.paid_at')}, 'YYYY-MM') as k, sum(p.amount)::bigint as n from v_live_payments p where ${inBranch('p.branch_id')} and ${onDays(sql`p.paid_at`, yearFrom, yearTo)} group by 1)
    select m.k, coalesce(e.n, 0) as leads, coalesce(g.n, 0) as registrations, coalesce(c.n, 0) as collected
    from m left join e on e.k = m.k left join g on g.k = m.k left join c on c.k = m.k order by m.k`)
  const regCourses = await rows<{ name: string; count: number; fee: number }>(sql`
    select coalesce(co.title, r.custom_course_title, 'Custom course') as name, count(*)::int as count, sum(r.total_fee)::bigint as fee
    from registrations r left join courses co on co.id = r.course_id where ${inBranch('r.branch_id')} and ${between(sql`r.enrollment_date`)} and ${NOT_TRANSFERRED_IN}
    group by 1 order by count desc, name limit 10`)
  const departments = await rows<{ name: string; count: number }>(sql`
    select coalesce(d.name, 'Other') as name, count(*)::int as count
    from registrations r left join departments d on d.id = r.department_id where ${inBranch('r.branch_id')} and ${between(sql`r.enrollment_date`)} and ${NOT_TRANSFERRED_IN}
    group by 1 order by count desc limit 8`)
  const statuses = await rows<{ name: string; count: number }>(sql`
    select e.status::text as name, count(*)::int as count from enquiries e where ${inBranch('e.branch_id')} and ${on('e.created_at')} group by 1 order by count desc`)
  const modes = await rows<{ name: string; count: number; total: number }>(sql`
    select coalesce(m.value, 'Other') as name, count(*)::int as count, sum(p.amount)::bigint as total
    from v_live_payments p left join lookups m on m.id = p.mode_id where ${inBranch('p.branch_id')} and ${on('p.paid_at')} group by 1 order by total desc`)

  const holds = await holdGraphs(tx, { from: q.from, to: q.to, branchId: b, by, keys })
  // the activity lines carry the discontinued too (same buckets, same order)
  series.forEach((s, i) => { s.discontinued = holds.series[i]?.discontinued ?? 0 })
  totals.discontinued = holds.totals.discontinued

  // money out: expenses per point, per month (the 12 months) and per branch; net profit = collected - expenses
  let profit: Graphs['profit'] = null
  if (seesExpenses(actor)) {
    const sp = await expenseSeries(tx, actor, { from: q.from, to: q.to, branchId: b, by })
    const mFrom = months[0]?.k ? `${months[0].k}-01` : q.from
    const sm = await expenseSeries(tx, actor, { from: mFrom, to: q.to, branchId: b, by: 'month' })
    const sb = await expenseByBranch(tx, actor, { from: q.from, to: q.to, branchId: b })
    const brIds = (await rows<{ id: string; name: string }>(sql`select id, name from branches where is_active and (${b}::uuid is null or id = ${b}::uuid) order by name`))
    const spentSeries = keys.map((k) => sp.get(k) ?? 0)
    const spent = spentSeries.reduce((a, c) => a + c, 0)
    profit = {
      spent, netProfit: totals.collected - spent, series: spentSeries, months: months.map((m) => sm.get(m.k) ?? 0),
      branches: brIds.map((x) => sb.get(x.id) ?? 0), headOffice: b ? 0 : sb.get('head-office') ?? 0,
    }
  }

  return withMoney(actor, {
    profit,
    from: q.from, to: q.to, by, series, totals, holds,
    months: months.map((m) => ({ key: m.k, leads: n(m.leads), registrations: n(m.registrations), collected: n(m.collected) })),
    regCourses: regCourses.map((r) => ({ name: r.name, count: n(r.count), fee: n(r.fee) })),
    departments: departments.map((r) => ({ name: r.name, count: n(r.count) })),
    statuses: statuses.map((r) => ({ name: r.name, count: n(r.count) })),
    modes: modes.map((r) => ({ name: r.name, count: n(r.count), total: n(r.total) })),
    funnel: { leads: n(f?.leads), visited: n(f?.visited), demo: n(f?.demo), registered: n(f?.registered), dead: n(f?.dead) },
    sources: sources.map((s) => ({ name: s.name, count: n(s.count), extra: n(s.extra) })),
    courses: courses.map((s) => ({ name: s.name, count: n(s.count), extra: n(s.extra) })),
    staff: staff.map((s) => ({ name: s.name, calls: n(s.calls), visits: n(s.visits), registrations: n(s.registrations) }))
      .filter((s) => s.calls + s.visits + s.registrations > 0).sort((a, c) => c.calls + c.visits * 3 + c.registrations * 10 - (a.calls + a.visits * 3 + a.registrations * 10)).slice(0, 12),
    branches: branches.map((r) => ({ name: r.name, leads: n(r.leads), registrations: n(r.registrations), collected: n(r.collected) })),
  }, ['total'])
}
