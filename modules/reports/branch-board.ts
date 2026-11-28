// The super admin's dashboard, all branches: one small card per active branch (today, the period picked, tomorrow)
// and the bars that compare the branches. Read-only, computed from the source tables like the rest of the dashboard.
// Money (fees collected, fees due) only with Reports → "See money" (zeroed on the server otherwise).
import { sql } from 'drizzle-orm'
import { assertCan } from '@/lib/auth/permissions'
import type { Actor, Tx } from '@/lib/db/withTenant'
import { NOT_TRANSFERRED_IN } from '@/lib/report-filters'
import { seesMoney } from '@/modules/reports/money'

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
  const day = (col: ReturnType<typeof sql>) => sql`(${col} at time zone 'Asia/Kolkata')::date`
  const rows = (await tx.execute<Record<string, unknown>>(sql`
    select br.id, br.code, br.name,
      (select count(*) filter (where ${day(sql`e.created_at`)} = ${today}::date)::int from enquiries e where e.branch_id = br.id and ${day(sql`e.created_at`)} between least(${from}::date, ${today}::date) and greatest(${to}::date, ${today}::date)) as enq_today,
      (select count(*)::int from enquiries e where e.branch_id = br.id and ${day(sql`e.created_at`)} between ${from}::date and ${to}::date) as enq_period,
      (select count(*) filter (where ${day(sql`r.created_at`)} = ${today}::date)::int from registrations r where r.branch_id = br.id and ${NOT_TRANSFERRED_IN} and ${day(sql`r.created_at`)} >= least(${from}::date, ${today}::date)) as reg_today,
      (select count(*)::int from registrations r where r.branch_id = br.id and ${NOT_TRANSFERRED_IN} and ${day(sql`r.created_at`)} between ${from}::date and ${to}::date) as reg_period,
      (select count(*) filter (where ${day(sql`c.called_at`)} = ${today}::date)::int from calls c where c.branch_id = br.id and ${day(sql`c.called_at`)} >= least(${from}::date, ${today}::date)) as calls_today,
      (select count(*)::int from calls c where c.branch_id = br.id and ${day(sql`c.called_at`)} between ${from}::date and ${to}::date) as calls_period,
      (select count(distinct ev.registration_id) filter (where ${day(sql`ev.at`)} = ${today}::date)::int from registration_events ev join registrations r on r.id = ev.registration_id
        where r.branch_id = br.id and ev.to_status = 'discontinued' and ev.from_status is distinct from ev.to_status and ${day(sql`ev.at`)} >= least(${from}::date, ${today}::date)) as disc_today,
      (select count(distinct ev.registration_id)::int from registration_events ev join registrations r on r.id = ev.registration_id
        where r.branch_id = br.id and ev.to_status = 'discontinued' and ev.from_status is distinct from ev.to_status and ${day(sql`ev.at`)} between ${from}::date and ${to}::date) as disc_period,
      (select coalesce(sum(p.amount) filter (where ${day(sql`p.paid_at`)} = ${today}::date), 0)::bigint from v_live_payments p where p.branch_id = br.id and ${day(sql`p.paid_at`)} >= least(${from}::date, ${today}::date)) as col_today,
      (select coalesce(sum(p.amount), 0)::bigint from v_live_payments p where p.branch_id = br.id and ${day(sql`p.paid_at`)} between ${from}::date and ${to}::date) as col_period,
      (select count(*)::int from enquiries e where e.branch_id = br.id and e.next_follow_up <= ${today}::date and e.status not in ('joined', 'dead')) as fu_today,
      (select count(*)::int from enquiries e where e.branch_id = br.id and e.next_follow_up = ${tomorrow}::date and e.status not in ('joined', 'dead')) as fu_tomorrow,
      (select count(*)::int from v_dues d join registrations r on r.id = d.registration_id where d.branch_id = br.id and r.status in ('active', 'on_hold') and d.due_date = ${today}::date) as due_today_n,
      (select coalesce(sum(d.amount), 0)::bigint from v_dues d join registrations r on r.id = d.registration_id where d.branch_id = br.id and r.status in ('active', 'on_hold') and d.due_date = ${today}::date) as due_today_amt,
      (select count(*)::int from v_dues d join registrations r on r.id = d.registration_id where d.branch_id = br.id and r.status in ('active', 'on_hold') and d.due_date = ${tomorrow}::date) as due_tom_n,
      (select coalesce(sum(d.amount), 0)::bigint from v_dues d join registrations r on r.id = d.registration_id where d.branch_id = br.id and r.status in ('active', 'on_hold') and d.due_date = ${tomorrow}::date) as due_tom_amt,
      (select count(*)::int from registrations r where r.branch_id = br.id and r.status = 'active') as students
    from branches br where br.is_active order by br.name`)).rows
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
