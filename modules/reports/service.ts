// Read-only numbers for the dashboard and Reports. Every figure is computed from the source tables/views (P6);
// nothing here is stored. RLS decides what the caller may count; branchId only narrows a super admin's view.
import { sql } from 'drizzle-orm'
import { assertCan } from '@/lib/auth/permissions'
import type { Actor, Tx } from '@/lib/db/withTenant'

export type Delta = { value: number; changePct: number | null } // changePct vs previous month, null when no baseline

export type Dashboard = {
  enquiries: Delta & { total: number }
  registrations: Delta & { total: number }
  students: number
  followUpsDue: number
  feesCollected: Delta & { total: number } // paise
  pendingDues: number // paise
  series: { label: string; enquiries: number; registrations: number }[] // last 12 months, oldest first
  byDepartment: { name: string; count: number }[]
  todaysFollowUps: { enquiryNo: string; name: string; course: string | null; dueDate: string; overdue: boolean }[]
  recentActivity: { who: string; what: string; at: string }[]
}

const pct = (cur: number, prev: number): number | null => (prev > 0 ? Math.round(((cur - prev) / prev) * 1000) / 10 : null)

export async function dashboard(tx: Tx, actor: Actor, branchId: string | null): Promise<Dashboard> {
  assertCan(actor.role, 'read', 'report')
  const b = branchId
  const one = async <T>(q: ReturnType<typeof sql>) => (await tx.execute<T & Record<string, unknown>>(q)).rows

  const [counts] = await one<{
    enq_total: number; enq_cur: number; enq_prev: number; reg_total: number; reg_cur: number; reg_prev: number; students: number; due: number
  }>(sql`
    select
      (select count(*)::int from enquiries where (${b}::uuid is null or branch_id = ${b})) as enq_total,
      (select count(*)::int from enquiries where date_trunc('month', created_at) = date_trunc('month', now()) and (${b}::uuid is null or branch_id = ${b})) as enq_cur,
      (select count(*)::int from enquiries where date_trunc('month', created_at) = date_trunc('month', now() - interval '1 month') and (${b}::uuid is null or branch_id = ${b})) as enq_prev,
      (select count(*)::int from registrations where (${b}::uuid is null or branch_id = ${b})) as reg_total,
      (select count(*)::int from registrations where date_trunc('month', created_at) = date_trunc('month', now()) and (${b}::uuid is null or branch_id = ${b})) as reg_cur,
      (select count(*)::int from registrations where date_trunc('month', created_at) = date_trunc('month', now() - interval '1 month') and (${b}::uuid is null or branch_id = ${b})) as reg_prev,
      (select count(*)::int from registrations where status = 'active' and (${b}::uuid is null or branch_id = ${b})) as students,
      (select count(*)::int from enquiries where next_follow_up <= current_date and status not in ('joined', 'dead') and (${b}::uuid is null or branch_id = ${b})) as due`)

  const [money] = await one<{ total: number; cur: number; prev: number; pending: number }>(sql`
    select
      coalesce(-sum(amount) filter (where entry_type = 'payment'), 0)::bigint as total,
      coalesce(-sum(amount) filter (where entry_type = 'payment' and date_trunc('month', created_at) = date_trunc('month', now())), 0)::bigint as cur,
      coalesce(-sum(amount) filter (where entry_type = 'payment' and date_trunc('month', created_at) = date_trunc('month', now() - interval '1 month')), 0)::bigint as prev,
      (select coalesce(sum(balance) filter (where balance > 0), 0)::bigint from v_fee_balance where (${b}::uuid is null or branch_id = ${b})) as pending
    from fee_ledger where (${b}::uuid is null or branch_id = ${b})`)

  const series = await one<{ label: string; enquiries: number; registrations: number }>(sql`
    select to_char(m, 'Mon') as label,
      (select count(*)::int from enquiries e where date_trunc('month', e.created_at) = m and (${b}::uuid is null or e.branch_id = ${b})) as enquiries,
      (select count(*)::int from registrations r where date_trunc('month', r.created_at) = m and (${b}::uuid is null or r.branch_id = ${b})) as registrations
    from generate_series(date_trunc('month', now()) - interval '11 months', date_trunc('month', now()), interval '1 month') m order by m`)

  const byDepartment = await one<{ name: string; count: number }>(sql`
    select d.name, count(*)::int as count from registrations r join departments d on d.id = r.department_id
    where r.status = 'active' and (${b}::uuid is null or r.branch_id = ${b}) group by d.name order by count desc, d.name`)

  const followUps = await one<{ enquiry_no: string; name: string; course: string | null; due: string; overdue: boolean }>(sql`
    select e.enquiry_no, trim(p.first_name || ' ' || coalesce(p.last_name, '')) as name, coalesce(c.title, d.name) as course,
      e.next_follow_up::text as due, e.next_follow_up < current_date as overdue
    from enquiries e join persons p on p.id = e.person_id left join courses c on c.id = e.course_id left join departments d on d.id = e.department_id
    where e.next_follow_up <= current_date and e.status not in ('joined', 'dead') and (${b}::uuid is null or e.branch_id = ${b})
    order by e.next_follow_up, e.created_at limit 6`)

  const activity = await one<{ who: string | null; action: string; entity: string; at: string }>(sql`
    select u.name as who, a.action, a.entity, a.at::text as at
    from audit_logs a left join users u on u.id = a.user_id
    where a.action <> 'login' and (${b}::uuid is null or a.branch_id = ${b}) order by a.at desc limit 8`)

  const n = (v: unknown) => Number(v ?? 0)
  return {
    enquiries: { total: n(counts.enq_total), value: n(counts.enq_cur), changePct: pct(n(counts.enq_cur), n(counts.enq_prev)) },
    registrations: { total: n(counts.reg_total), value: n(counts.reg_cur), changePct: pct(n(counts.reg_cur), n(counts.reg_prev)) },
    students: n(counts.students),
    followUpsDue: n(counts.due),
    feesCollected: { total: n(money.total), value: n(money.cur), changePct: pct(n(money.cur), n(money.prev)) },
    pendingDues: n(money.pending),
    series: series.map((s) => ({ label: s.label, enquiries: n(s.enquiries), registrations: n(s.registrations) })),
    byDepartment: byDepartment.map((d) => ({ name: d.name, count: n(d.count) })),
    todaysFollowUps: followUps.map((f) => ({ enquiryNo: f.enquiry_no, name: f.name, course: f.course, dueDate: f.due, overdue: f.overdue })),
    recentActivity: activity.map((a) => ({ who: a.who ?? 'System', what: `${a.action.replace(/_/g, ' ')} ${a.entity.replace(/_/g, ' ')}`, at: a.at })),
  }
}

export type Reports = {
  dues: { bucket: string; count: number; amount: number }[] // paise
  funnel: { enquiries: number; demo: number; joined: number; registered: number; dead: number }
  branches: { code: string; name: string; enquiries: number; registrations: number; collected: number; pending: number }[]
  sources: { source: string; enquiries: number; joined: number }[]
}

export async function reports(tx: Tx, actor: Actor, branchId: string | null): Promise<Reports> {
  assertCan(actor.role, 'read', 'report')
  const b = branchId
  const rows = async <T>(q: ReturnType<typeof sql>) => (await tx.execute<T & Record<string, unknown>>(q)).rows
  const n = (v: unknown) => Number(v ?? 0)

  const dues = await rows<{ bucket: string; count: number; amount: number }>(sql`
    select bucket, count(*)::int as count, sum(amount)::bigint as amount from v_dues
    where (${b}::uuid is null or branch_id = ${b}) group by bucket`)
  const order = ['upcoming', '0-15', '16-30', '30+']

  const [f] = await rows<{ enquiries: number; demo: number; joined: number; registered: number; dead: number }>(sql`
    select count(*)::int as enquiries,
      count(*) filter (where exists (select 1 from enquiry_events v where v.enquiry_id = e.id and v.to_status = 'demo'))::int as demo,
      count(*) filter (where status = 'joined')::int as joined,
      count(*) filter (where exists (select 1 from registrations r where r.enquiry_id = e.id))::int as registered,
      count(*) filter (where status = 'dead')::int as dead
    from enquiries e where (${b}::uuid is null or e.branch_id = ${b})`)

  const branches = await rows<{ code: string; name: string; enquiries: number; registrations: number; collected: number; pending: number }>(sql`
    select br.code, br.name,
      (select count(*)::int from enquiries e where e.branch_id = br.id) as enquiries,
      (select count(*)::int from registrations r where r.branch_id = br.id) as registrations,
      (select coalesce(-sum(l.amount) filter (where l.entry_type = 'payment'), 0)::bigint from fee_ledger l where l.branch_id = br.id) as collected,
      (select coalesce(sum(v.balance) filter (where v.balance > 0), 0)::bigint from v_fee_balance v where v.branch_id = br.id) as pending
    from branches br where br.is_active and (${b}::uuid is null or br.id = ${b}) order by br.name`)

  const sources = await rows<{ source: string; enquiries: number; joined: number }>(sql`
    select coalesce(l.value, 'Unknown') as source, count(*)::int as enquiries, count(*) filter (where e.status = 'joined')::int as joined
    from enquiries e left join lookups l on l.id = e.source_id where (${b}::uuid is null or e.branch_id = ${b})
    group by l.value order by enquiries desc`)

  return {
    dues: order.map((k) => { const r = dues.find((d) => d.bucket === k); return { bucket: k, count: n(r?.count), amount: n(r?.amount) } }),
    funnel: { enquiries: n(f.enquiries), demo: n(f.demo), joined: n(f.joined), registered: n(f.registered), dead: n(f.dead) },
    branches: branches.map((r) => ({ code: r.code, name: r.name, enquiries: n(r.enquiries), registrations: n(r.registrations), collected: n(r.collected), pending: n(r.pending) })),
    sources: sources.map((s) => ({ source: s.source, enquiries: n(s.enquiries), joined: n(s.joined) })),
  }
}
