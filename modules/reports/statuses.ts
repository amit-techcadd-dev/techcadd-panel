// Students by where they stand (active, on hold, discontinued, completed) and the money behind each: the course fees
// agreed (after discounts), what was collected, and what is still unpaid. For a discontinued student the unpaid part
// is revenue lost; for one on hold it is revenue waiting. A student moved to another branch counts once, at the new
// registration (the old one is 'transferred' and left out). RLS decides which rows count; branchId narrows head office.
import { sql, type SQL } from 'drizzle-orm'
import type { Tx } from '@/lib/db/withTenant'

export const STUDENT_STATUSES = ['active', 'on_hold', 'discontinued', 'completed'] as const
export type StudentStatus = (typeof STUDENT_STATUSES)[number]
export type StatusMoney = { status: StudentStatus; students: number; fees: number; collected: number; due: number } // paise

const n = (v: unknown) => Number(v ?? 0)
const inBranch = (b: string | null, col: string) => sql`(${b}::uuid is null and ${sql.raw(col)} in (select id from branches where is_active) or ${sql.raw(col)} = ${b}::uuid)`
// net course fees, money in (payments less refunds), and the balance, from the ledger
/** A real change of status: not a "dates changed" note (same status again), and not an old-system import (dated the day
 * of the import, not the day it happened). Event alias `ev`. */
const REAL_CHANGE = sql`ev.from_status is distinct from ev.to_status and coalesce(ev.note, '') not like 'Imported:%'`
const MONEY = sql`coalesce(sum(fb.charged - fb.discounted), 0)::bigint as fees, coalesce(sum(fb.charged - fb.discounted - fb.balance), 0)::bigint as collected,
  coalesce(sum(greatest(fb.balance, 0)), 0)::bigint as due`

/** Every student by their status today, with the money (Reports). */
export async function studentsByStatus(tx: Tx, b: string | null, where: SQL = sql`true`): Promise<StatusMoney[]> {
  const rows = (await tx.execute<Record<string, unknown>>(sql`
    select r.status::text as status, count(*)::int as students, ${MONEY}
    from registrations r left join v_fee_balance fb on fb.registration_id = r.id
    where r.status <> 'transferred' and ${inBranch(b, 'r.branch_id')} and ${where} group by 1`)).rows
  return STUDENT_STATUSES.map((s) => {
    const r = rows.find((x) => x.status === s)
    return { status: s, students: n(r?.students), fees: n(r?.fees), collected: n(r?.collected), due: n(r?.due) }
  })
}

/** Per branch: how many on hold / discontinued, and the fees left unpaid by those discontinued (Reports, head office). */
export async function branchHolds(tx: Tx, b: string | null): Promise<Map<string, { onHold: number; discontinued: number; lost: number; completed: number }>> {
  const rows = (await tx.execute<Record<string, unknown>>(sql`
    select r.branch_id, count(*) filter (where r.status = 'on_hold')::int as on_hold, count(*) filter (where r.status = 'discontinued')::int as discontinued, count(*) filter (where r.status = 'completed')::int as completed,
      coalesce(sum(greatest(fb.balance, 0)) filter (where r.status = 'discontinued'), 0)::bigint as lost
    from registrations r left join v_fee_balance fb on fb.registration_id = r.id
    where r.status in ('on_hold', 'discontinued', 'completed') and ${inBranch(b, 'r.branch_id')} group by 1`)).rows
  return new Map(rows.map((r) => [String(r.branch_id), { onHold: n(r.on_hold), discontinued: n(r.discontinued), lost: n(r.lost), completed: n(r.completed) }]))
}

/** Per day / month: students put on hold, discontinued and resumed, and the fees the first two still leave unpaid. */
export type StopPoint = { key: string; onHold: number; onHoldDue: number; discontinued: number; discontinuedDue: number; resumed: number }

/** On hold / discontinued / resumed per day or month from `from` to `to` (India days), every bucket present. */
export async function stopSeries(tx: Tx, q: { from: string; to: string; branchId: string | null; by: 'day' | 'month'; keys: string[] }): Promise<StopPoint[]> {
  const at = sql.raw(`(ev.at at time zone 'Asia/Kolkata')::date`)
  const bucket = q.by === 'day' ? sql`to_char(${at}, 'YYYY-MM-DD')` : sql`to_char(${at}, 'YYYY-MM')`
  const due = sql`greatest(coalesce(fb.balance, 0), 0)`
  const rows = (await tx.execute<Record<string, unknown>>(sql`
    select ${bucket} as k,
      count(*) filter (where ev.to_status = 'on_hold')::int as h, coalesce(sum(${due}) filter (where ev.to_status = 'on_hold'), 0)::bigint as hd,
      count(*) filter (where ev.to_status = 'discontinued')::int as d, coalesce(sum(${due}) filter (where ev.to_status = 'discontinued'), 0)::bigint as dd,
      count(*) filter (where ev.to_status = 'active' and ev.from_status in ('on_hold', 'discontinued'))::int as a
    from registration_events ev join registrations r on r.id = ev.registration_id left join v_fee_balance fb on fb.registration_id = r.id
    where ${inBranch(q.branchId, 'r.branch_id')} and ${at} between ${q.from}::date and ${q.to}::date and ${REAL_CHANGE} group by 1`)).rows
  const m = new Map(rows.map((r) => [String(r.k), r]))
  return q.keys.map((k) => {
    const r = m.get(k)
    return { key: k, onHold: n(r?.h), onHoldDue: n(r?.hd), discontinued: n(r?.d), discontinuedDue: n(r?.dd), resumed: n(r?.a) }
  })
}

export type StopRow = { regNo: string; name: string; course: string; branch: string; status: 'on_hold' | 'discontinued'; at: string; note: string | null; fees: number; collected: number; due: number; stillSo: boolean }
export type HoldGraphs = {
  /** students put on hold, discontinued, and brought back (resumed) per day / month of the period */
  series: StopPoint[]
  totals: { onHold: number; discontinued: number; resumed: number }
  /** the money of the students discontinued / put on hold in the period (as it stands today) */
  money: { discontinued: { fees: number; collected: number; due: number }; onHold: { fees: number; collected: number; due: number } }
  /** the students registered in the period, by their status today */
  intake: StatusMoney[]
  courses: { name: string; count: number; due: number }[] // discontinued in the period, per course
  branches: { name: string; onHold: number; discontinued: number; lost: number }[]
  months: StopPoint[] // the last 12 months to the period's end
  recent: StopRow[]
}

/** Hold and discontinue over a period, from the registration history (Graphs). Days are India days. */
export async function holdGraphs(tx: Tx, q: { from: string; to: string; branchId: string | null; by: 'day' | 'month'; keys: string[] }): Promise<HoldGraphs> {
  const b = q.branchId
  const rows = async <T>(query: SQL) => (await tx.execute<T & Record<string, unknown>>(query)).rows
  const at = sql.raw(`(ev.at at time zone 'Asia/Kolkata')::date`)
  const inPeriod = sql`${at} between ${q.from}::date and ${q.to}::date`
  const EV = sql`registration_events ev join registrations r on r.id = ev.registration_id`
  const where = sql`${inBranch(b, 'r.branch_id')} and ${inPeriod} and ${REAL_CHANGE}`

  const series = await stopSeries(tx, q)
  const totals = series.reduce((t, s) => ({ onHold: t.onHold + s.onHold, discontinued: t.discontinued + s.discontinued, resumed: t.resumed + s.resumed }), { onHold: 0, discontinued: 0, resumed: 0 })

  // each student once per kind (put on hold twice in the period still counts their fees once)
  const [mo] = await rows<Record<string, number>>(sql`
    with s as (select distinct ev.registration_id, ev.to_status from ${EV} where ${where} and ev.to_status in ('on_hold', 'discontinued'))
    select ${sql.raw(['discontinued', 'on_hold'].flatMap((k) => [
      `coalesce(sum(fb.charged - fb.discounted) filter (where s.to_status = '${k}'), 0)::bigint as ${k}_fees`,
      `coalesce(sum(fb.charged - fb.discounted - fb.balance) filter (where s.to_status = '${k}'), 0)::bigint as ${k}_collected`,
      `coalesce(sum(greatest(fb.balance, 0)) filter (where s.to_status = '${k}'), 0)::bigint as ${k}_due`]).join(', '))}
    from s left join v_fee_balance fb on fb.registration_id = s.registration_id`)
  const money = (k: string) => ({ fees: n(mo?.[`${k}_fees`]), collected: n(mo?.[`${k}_collected`]), due: n(mo?.[`${k}_due`]) })

  const intake = await studentsByStatus(tx, b, sql`r.enrollment_date between ${q.from}::date and ${q.to}::date and not exists (select 1 from registration_transfers t where t.to_registration_id = r.id)`)

  const courses = await rows<{ name: string; count: number; due: number }>(sql`
    with s as (select distinct ev.registration_id from ${EV} where ${where} and ev.to_status = 'discontinued')
    select coalesce(co.title, r.custom_course_title, 'Custom course') as name, count(*)::int as count, coalesce(sum(greatest(fb.balance, 0)), 0)::bigint as due
    from s join registrations r on r.id = s.registration_id left join courses co on co.id = r.course_id left join v_fee_balance fb on fb.registration_id = r.id
    group by 1 order by count desc limit 10`)

  const branches = await rows<{ name: string; h: number; d: number; lost: number }>(sql`
    select br.name, count(distinct ev.registration_id) filter (where ev.to_status = 'on_hold')::int as h,
      count(distinct ev.registration_id) filter (where ev.to_status = 'discontinued')::int as d,
      (select coalesce(sum(greatest(fb.balance, 0)), 0)::bigint from v_fee_balance fb where fb.registration_id in
        (select ev.registration_id from registration_events ev where ev.branch_id = br.id and ev.to_status = 'discontinued' and ${REAL_CHANGE}
          and ${inPeriod})) as lost
    from branches br left join registration_events ev on ev.branch_id = br.id and ${inPeriod} and ${REAL_CHANGE}
    where br.is_active and (${b}::uuid is null or br.id = ${b}::uuid) group by br.id, br.name order by br.name`)

  // the last 12 months, whatever the period
  const mKeys = Array.from({ length: 12 }, (_, i) => { const d = new Date(`${q.to.slice(0, 7)}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 11 + i); return d.toISOString().slice(0, 7) })
  const months = await stopSeries(tx, { from: `${mKeys[0]}-01`, to: q.to, branchId: b, by: 'month', keys: mKeys })

  const recent = await rows<Record<string, unknown>>(sql`
    select r.reg_no, trim(p.first_name || ' ' || coalesce(p.last_name, '')) as name, coalesce(co.title, r.custom_course_title, '—') as course, br.name as branch,
      ev.to_status::text as status, ev.at::text as at, ev.note, (r.status = ev.to_status) as still_so,
      coalesce(fb.charged - fb.discounted, 0)::bigint as fees, coalesce(fb.charged - fb.discounted - fb.balance, 0)::bigint as collected, greatest(coalesce(fb.balance, 0), 0)::bigint as due
    from ${EV} join persons p on p.id = r.person_id join branches br on br.id = r.branch_id left join courses co on co.id = r.course_id
      left join v_fee_balance fb on fb.registration_id = r.id
    where ${where} and ev.to_status in ('on_hold', 'discontinued') order by ev.at desc limit 25`)

  return {
    series, totals,
    money: { discontinued: money('discontinued'), onHold: money('on_hold') },
    intake,
    courses: courses.map((c) => ({ name: c.name, count: n(c.count), due: n(c.due) })),
    branches: branches.map((r) => ({ name: r.name, onHold: n(r.h), discontinued: n(r.d), lost: n(r.lost) })),
    months,
    recent: recent.map((r) => ({
      regNo: String(r.reg_no), name: String(r.name), course: String(r.course), branch: String(r.branch), status: r.status as StopRow['status'], at: String(r.at),
      note: (r.note as string) ?? null, fees: n(r.fees), collected: n(r.collected), due: n(r.due), stillSo: !!r.still_so,
    })),
  }
}
