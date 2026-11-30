// Staff profile -> the HR side of one person over the period, everything in one place: attendance (with short leave and
// time deducted), leaves, tasks (given to them, with their daily work) and weekly reports with the manager's summary.
// Each part only for a viewer with its own tick (See staff attendance, See every task, See everyone's weekly report),
// read on the viewer's own connection (RLS: a branch sees its own staff).
import { sql } from 'drizzle-orm'
import { z } from 'zod'
import { can } from '@/lib/auth/permissions'
import { withTenant, type Actor, type Tx } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'
import { buildRows, listEmployees, type AttRow } from '@/modules/hr/attendance'
import { listTasks, type TaskRow } from '@/modules/hr/tasks'

export type StaffWork = {
  /** an HR profile (employee code, shift); null = no HR profile */
  employee: { empCode: string; designation: string | null; department: string | null; joiningDate: string | null } | null
  attendance: null | {
    from: string; to: string
    present: number; full: number; half: number; short: number; absent: number; leave: number; off: number; late: number; noCheckOut: number
    lateMins: number; earlyMins: number; overtimeMins: number; workedMins: number; deductionMins: number; awayMins: number; shortLeaves: number
    /** the days that were not plain full days (late, short, absent, leave...), newest first, at most 40 */
    notable: { day: string; weekday: string; type: string; tone: string; checkIn: string | null; checkOut: string | null; lateMins: number; earlyMins: number; workedMins: number; deductionMins: number; awayMins: number; note: string }[]
  }
  leaves: null | { id: string; type: string; from: string; to: string; days: number; hours: number | null; status: string; reason: string | null }[]
  tasks: null | { list: TaskRow[]; gave: number }
  weekly: null | { week: string; selfRating: number | null; done: string | null; highlight: string | null; blockers: string | null; nextPlan: string | null; submittedAt: string | null; reviewRating: number | null; reviewStatus: string | null; ackAt: string | null; reviewer: string | null; wentWell: string | null; toImprove: string | null }[]
}

const uuid = z.string().uuid()
const shift = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)

export async function staffWork(actor: Actor, rawId: string, p: { from: string; to: string }): Promise<StaffWork> {
  return withTenant(actor, (tx) => staffWorkTx(tx, actor, rawId, p))
}

/** The same, on a transaction already open (tests). */
export async function staffWorkTx(tx: Tx, actor: Actor, rawId: string, p: { from: string; to: string }): Promise<StaffWork> {
  const id = uuid.parse(rawId)
  const seeAtt = can(actor, 'read', 'staff'), seeTasks = can(actor, 'read', 'task'), seeWeekly = can(actor, 'read', 'weeklyreport') || can(actor, 'approve', 'weeklyreport')
  const today = todayIST()
  const to = p.to > today ? today : p.to
  {
    const [e] = (await tx.execute<{ emp_code: string; designation: string | null; department: string | null; joining_date: string | null }>(sql`
      select emp_code, designation, department, joining_date::text from hr_employees where user_id = ${id}`)).rows
    const out: StaffWork = { employee: e ? { empCode: e.emp_code, designation: e.designation, department: e.department, joiningDate: e.joining_date } : null, attendance: null, leaves: null, tasks: null, weekly: null }

    if (seeAtt && e) {
      const emp = (await listEmployees(tx, actor, null)).find((x) => x.userId === id)
      if (emp && p.from <= to) {
        // the sheet is worked out at most 62 days at a time: a longer period goes in parts
        const rows: AttRow[] = []
        for (let f = p.from; f <= to; f = shift(f, 60)) rows.push(...(await buildRows(tx, [emp], f, shift(f, 59) < to ? shift(f, 59) : to, today)))
        const a = { from: p.from, to, present: 0, full: 0, half: 0, short: 0, absent: 0, leave: 0, off: 0, late: 0, noCheckOut: 0, lateMins: 0, earlyMins: 0, overtimeMins: 0, workedMins: 0, deductionMins: 0, awayMins: 0, shortLeaves: 0, notable: [] as NonNullable<StaffWork['attendance']>['notable'] }
        for (const r of rows) {
          const t = r.info.type
          if ((r.checkIn && t !== 'Location Not Confirmed') || t === 'Marked Present') a.present++
          if (t === 'Full Day') a.full++
          if (t === 'Half Day') a.half++
          if (t === 'Short Day') a.short++
          if (t === 'Absent') a.absent++
          if (t === 'No Check-Out') a.noCheckOut++
          if (r.info.tone === 'leave') a.leave += t === 'Half-Day Leave' ? 0.5 : 1
          if (r.info.tone === 'off') a.off++
          if (r.info.timing.lateMins > 0) a.late++
          a.lateMins += r.info.timing.lateMins; a.earlyMins += r.info.timing.earlyLeaveMins; a.overtimeMins += r.info.timing.overtimeMins
          a.workedMins += r.info.workedMins; a.deductionMins += r.info.deductionMins; a.awayMins += r.info.awayMins; a.shortLeaves += r.shortLeaves.length
        }
        a.notable = rows.filter((r) => r.info.type && r.info.type !== 'Weekly Off' && r.info.type !== 'Holiday' && (r.info.type !== 'Full Day' || r.info.deductionMins > 0 || r.shortLeaves.length > 0))
          .sort((x, y) => y.day.localeCompare(x.day)).slice(0, 40)
          .map((r) => ({ day: r.day, weekday: r.weekday, type: r.info.type, tone: r.info.tone, checkIn: r.checkIn, checkOut: r.checkOut, lateMins: r.info.timing.lateMins, earlyMins: r.info.timing.earlyLeaveMins,
            workedMins: r.info.workedMins, deductionMins: r.info.deductionMins, awayMins: r.info.awayMins,
            note: [r.holiday, r.leave?.typeName, r.presentReason && `Marked present: ${r.presentReason}`, r.editReason && `Edited: ${r.editReason}`, ...r.shortLeaves.map((s) => `Short leave ${s.out}–${s.back ?? 'not back'}`)].filter(Boolean).join(' · ') }))
        out.attendance = a
      }
    }

    if ((seeAtt || can(actor, 'approve', 'staff')) && e) {
      out.leaves = (await tx.execute<{ id: string; type: string; from_day: string; to_day: string; days: string; hours: string | null; status: string; reason: string | null }>(sql`
        select l.id, t.name as type, l.from_day::text, l.to_day::text, l.days::text, l.hours::text, l.status::text, l.reason
        from hr_leaves l join hr_leave_types t on t.id = l.leave_type_id
        where l.user_id = ${id} and l.from_day <= ${p.to}::date and l.to_day >= ${p.from}::date order by l.from_day desc limit 100`)).rows
        .map((r) => ({ id: r.id, type: r.type, from: r.from_day, to: r.to_day, days: Number(r.days), hours: r.hours == null ? null : Number(r.hours), status: r.status, reason: r.reason }))
    }

    if (seeTasks) {
      const list = await listTasks(tx, actor, 'all', { status: 'all', of: id, from: p.from, to: p.to, limit: 2000 })
      const gave = Number((await tx.execute<{ n: number }>(sql`select count(*)::int as n from tasks where assigned_by = ${id}
        and (created_at at time zone 'Asia/Kolkata')::date between ${p.from}::date and ${p.to}::date`)).rows[0]?.n ?? 0)
      out.tasks = { list, gave }
    }

    if (seeWeekly) {
      out.weekly = (await tx.execute<{ week: string; self_rating: number | null; done: string | null; highlight: string | null; blockers: string | null; next_plan: string | null; submitted_at: string | null
        rating: number | null; status: string | null; ack_at: string | null; reviewer: string | null; went_well: string | null; to_improve: string | null }>(sql`
        with weeks as (
          select week_start from weekly_reports where user_id = ${id} and week_start between ${shift(p.from, -6)}::date and ${p.to}::date
          union select week_start from weekly_reviews where user_id = ${id} and week_start between ${shift(p.from, -6)}::date and ${p.to}::date)
        select w.week_start::text as week, r.self_rating, r.done, r.highlight, r.blockers, r.next_plan, r.submitted_at::text,
          v.rating, v.status::text, v.ack_at::text, (select u.name from users u where u.id = v.reviewer_id) as reviewer, v.went_well, v.to_improve
        from weeks w left join weekly_reports r on r.user_id = ${id} and r.week_start = w.week_start
          left join weekly_reviews v on v.user_id = ${id} and v.week_start = w.week_start
        order by w.week_start desc limit 60`)).rows
        .map((r) => ({ week: r.week, selfRating: r.self_rating == null ? null : Number(r.self_rating), done: r.done, highlight: r.highlight, blockers: r.blockers, nextPlan: r.next_plan, submittedAt: r.submitted_at,
          reviewRating: r.rating == null ? null : Number(r.rating), reviewStatus: r.status, ackAt: r.ack_at, reviewer: r.reviewer, wentWell: r.went_well, toImprove: r.to_improve }))
    }
    return out
  }
}
