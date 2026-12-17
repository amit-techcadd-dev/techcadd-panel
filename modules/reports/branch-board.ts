// The super admin's dashboard, all branches: one small card per active branch (today, the period picked, tomorrow)
// and the bars that compare the branches. Read-only, computed from the source tables like the rest of the dashboard.
// Money (fees collected, fees due) only with Reports → "See money" (zeroed on the server otherwise).
import { sql } from 'drizzle-orm'
import { assertCan } from '@/lib/auth/permissions'
import type { Actor, Tx } from '@/lib/db/withTenant'
import { NOT_TRANSFERRED_IN } from '@/lib/report-filters'
import { seesMoney } from '@/modules/reports/money'
import { onDays } from '@/modules/reports/where'

/** today / in the period picked */
export type TP = { today: number; period: number }
export type BranchCard = {
  id: string; code: string; name: string
  enquiries: TP; registrations: TP; calls: TP; discontinued: TP
  /** paise */
  collected: TP
  /** enquiry follow-ups due: today (and overdue) and tomorrow */
  followUps: { today: number; tomorrow: number }
  /** fee installments of students still studying due today and tomorrow: how many, and how much (paise) */
  dueToday: { count: number; amount: number }; dueTomorrow: { count: number; amount: number }
  activeStudents: number
}
export type BranchBoard = { money: boolean; today: string; tomorrow: string; from: string; to: string; branches: BranchCard[] }

const todayIn = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10)
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10)

export async function branchBoard(tx: Tx, actor: Actor, range: { from: string; to: string }): Promise<BranchBoard> {
  assertCan(actor, 'read', 'report')
  const today = todayIn(), tomorrow = addDays(today, 1)
  const { from, to } = range
  const first = from < today ? from : today, last = to > today ? to : today // the period and today
  const rows = (await tx.execute<Record<string, unknown>>(sql`
    -- each table read once and counted per branch (a sub-query per number per branch read them 20 times a branch)
    with e as (select e.branch_id, count(*) filter (where ${onDays(sql`e.created_at`, today, today)})::int as enq_today, count(*) filter (where ${onDays(sql`e.created_at`, from, to)})::int as enq_period,
        count(*) filter (where e.next_follow_up <= ${today}::date and e.status not in ('joined', 'dead'))::int as fu_today,
        count(*) filter (where e.next_follow_up = ${tomorrow}::date and e.status not in ('joined', 'dead'))::int as fu_tomorrow
      from enquiries e group by 1),
    r as (select r.branch_id, count(*) filter (where r.enrollment_date = ${today}::date and ${NOT_TRANSFERRED_IN})::int as reg_today,
        -- registrations on their registration date (back-dated: in that month)
        count(*) filter (where r.enrollment_date between ${from}::date and ${to}::date and ${NOT_TRANSFERRED_IN})::int as reg_period,
        count(*) filter (where r.status = 'active')::int as students
      from registrations r group by 1),
    c as (select c.branch_id, count(*) filter (where ${onDays(sql`c.called_at`, today, today)})::int as calls_today, count(*) filter (where ${onDays(sql`c.called_at`, from, to)})::int as calls_period
      from calls c where ${onDays(sql`c.called_at`, first, last)} group by 1),
    x as (select r.branch_id, count(distinct ev.registration_id) filter (where ${onDays(sql`ev.at`, today, today)})::int as disc_today, count(distinct ev.registration_id) filter (where ${onDays(sql`ev.at`, from, to)})::int as disc_period
      from registration_events ev join registrations r on r.id = ev.registration_id
      where ev.to_status = 'discontinued' and ev.from_status is distinct from ev.to_status and ${onDays(sql`ev.at`, first, last)} group by 1),
    p as (select p.branch_id, sum(p.amount) filter (where ${onDays(sql`p.paid_at`, today, today)})::bigint as col_today, sum(p.amount) filter (where ${onDays(sql`p.paid_at`, from, to)})::bigint as col_period
      from v_live_payments p where ${onDays(sql`p.paid_at`, first, last)} group by 1),
    d as (select d.branch_id, count(*) filter (where d.due_date = ${today}::date)::int as due_today_n, sum(d.amount) filter (where d.due_date = ${today}::date)::bigint as due_today_amt,
        count(*) filter (where d.due_date = ${tomorrow}::date)::int as due_tom_n, sum(d.amount) filter (where d.due_date = ${tomorrow}::date)::bigint as due_tom_amt
      from v_dues d join registrations r on r.id = d.registration_id where r.status in ('active', 'on_hold') and d.due_date in (${today}::date, ${tomorrow}::date) group by 1)
    select br.id, br.code, br.name, e.*, r.*, c.*, x.*, p.*, d.*
    from branches br left join e on e.branch_id = br.id left join r on r.branch_id = br.id left join c on c.branch_id = br.id left join x on x.branch_id = br.id
      left join p on p.branch_id = br.id left join d on d.branch_id = br.id
    where br.is_active order by br.name`)).rows
  const n = (v: unknown) => Number(v ?? 0)
  const money = seesMoney(actor)
  const m = (v: unknown) => (money ? n(v) : 0)
  return {
    money, today, tomorrow, from, to,
    branches: rows.map((r) => ({
      id: String(r.id), code: String(r.code ?? ''), name: String(r.name ?? ''),
      enquiries: { today: n(r.enq_today), period: n(r.enq_period) },
      registrations: { today: n(r.reg_today), period: n(r.reg_period) },
      calls: { today: n(r.calls_today), period: n(r.calls_period) },
      discontinued: { today: n(r.disc_today), period: n(r.disc_period) },
      collected: { today: m(r.col_today), period: m(r.col_period) },
      followUps: { today: n(r.fu_today), tomorrow: n(r.fu_tomorrow) },
      dueToday: { count: n(r.due_today_n), amount: m(r.due_today_amt) },
      dueTomorrow: { count: n(r.due_tom_n), amount: m(r.due_tom_amt) },
      activeStudents: n(r.students),
    }))
      // the busiest branches first (the period's enquiries, registrations and calls), then by name
      .sort((x, y) => (y.enquiries.period + y.registrations.period + y.calls.period) - (x.enquiries.period + x.registrations.period + x.calls.period) || x.name.localeCompare(y.name)),
  }
}
