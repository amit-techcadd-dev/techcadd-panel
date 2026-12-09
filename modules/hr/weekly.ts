// The weekly summary (migration 0138): one week of one person, the employee's part and the manager's part side by side
// with the week's facts, worked out from attendance and tasks (never typed).
//   Step 1  the employee writes their report (done, next, in the way, their win, a self-rating)      - My HR
//   Step 2  the week's facts: days present / late / absent / on leave, hours, tasks done / open      - automatic
//   Step 3  the manager writes their summary (rating, went well, to improve, goals), saves a draft,   - Weekly Reports
//           then shares it: the employee's report closes
//   Step 4  the employee acknowledges it, with a reply if they want                                   - My HR
// Who: the manager = someone with "Review" (weeklyreport:approve) in the branch, never about themself. "See everyone's"
// (weeklyreport:read) reads every summary of the branch. The employee sees the manager's part only once shared (RLS).
// The facts follow the other areas' ticks: attendance with "See" (Staff Attendance) or one's own; tasks with "See
// every task" or one's own - without the tick the reader is told, never shown another area's data.
import { and, desc, eq, inArray, lte, sql } from 'drizzle-orm'
import { z } from 'zod'
import { audit } from '@/lib/audit'
import { assertCan, can } from '@/lib/auth/permissions'
import { branches, hrEmployees, users, weeklyReports, weeklyReviews } from '@/lib/db/schema'
import type { Actor, Tx } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'
import { buildRows, type HrEmployeeLite } from './attendance'
import { reportLateness, weekStartOf } from './days'
import type { WeeklyReportRow } from './reports'

const UUID = /^[0-9a-f-]{36}$/i
const MONDAY = /^\d{4}-\d{2}-\d{2}$/
/** How far back a manager may still write a summary. */
export const REVIEW_WEEKS_BACK = 8

export const RATING_LABEL = ['', 'Needs attention', 'Below expectations', 'Met expectations', 'Strong', 'Outstanding'] as const

const addDays = (day: string, n: number) => { const d = new Date(`${day}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const iso = (v: Date | string | null | undefined) => (v ? new Date(v).toISOString() : null)
const cleanWeek = (raw: string | null | undefined) => {
  const now = weekStartOf(todayIST())
  if (!raw) return now
  if (!MONDAY.test(raw) || weekStartOf(raw) !== raw) throw new Error('Pick a week (its Monday)')
  if (raw > now) throw new Error('That week has not come yet')
  return raw
}

// ---- the week's facts ----------------------------------------------------------------------------------------------

export type WeekFacts = {
  from: string; to: string
  /** null: the reader may not see attendance (no "See" on Staff Attendance) */
  attendance: { workDays: number; present: number; late: number; absent: number; leave: number; halfOrShort: number; noCheckout: number; workedMins: number; deductionMins: number } | null
  /** null: the reader may not see this person's tasks (no "See every task") */
  tasks: { done: number; given: number; open: number; overdue: number; doneTitles: string[] } | null
}

async function employeeLite(tx: Tx, userId: string): Promise<HrEmployeeLite | null> {
  const [r] = await tx.select({
    userId: hrEmployees.userId, branchId: hrEmployees.branchId, branch: branches.name, name: users.name, empCode: hrEmployees.empCode,
    designation: hrEmployees.designation, department: hrEmployees.department, cardUid: hrEmployees.cardUid, joiningDate: hrEmployees.joiningDate, exitDate: hrEmployees.exitDate,
    shiftStart: hrEmployees.shiftStart, shiftEnd: hrEmployees.shiftEnd, breakStart: hrEmployees.breakStart, breakEnd: hrEmployees.breakEnd,
    since: sql<string>`coalesce(${hrEmployees.joiningDate}, (${hrEmployees.createdAt} at time zone 'Asia/Kolkata')::date)::text`,
  }).from(hrEmployees).innerJoin(users, eq(users.id, hrEmployees.userId)).innerJoin(branches, eq(branches.id, hrEmployees.branchId)).where(eq(hrEmployees.userId, userId))
  return r ? { ...r, joiningDate: r.joiningDate ? String(r.joiningDate) : null, exitDate: r.exitDate ? String(r.exitDate) : null } : null
}

/** Monday..Sunday of a week (up to today for the running week): attendance and tasks, as far as the reader may see. */
export async function weekFacts(tx: Tx, actor: Actor, emp: HrEmployeeLite, week: string): Promise<WeekFacts> {
  const today = todayIST()
  const from = week, end = addDays(week, 6), to = end > today ? today : end
  const self = emp.userId === actor.userId
  let attendance: WeekFacts['attendance'] = null
  if (self || can(actor, 'read', 'staff')) {
    const rows = await buildRows(tx, [emp], from, to, today)
    const a = { workDays: 0, present: 0, late: 0, absent: 0, leave: 0, halfOrShort: 0, noCheckout: 0, workedMins: 0, deductionMins: 0 }
    for (const r of rows) {
      const t = r.info.type
      if (t && r.info.tone !== 'off' && t !== 'Not In Yet') a.workDays++
      if ((r.checkIn && t !== 'Location Not Confirmed') || t === 'Marked Present') a.present++
      if (r.info.timing.lateMins > 0) a.late++
      if (t === 'Absent') a.absent++
      if (r.info.tone === 'leave') a.leave += r.leave?.halfDay ? 0.5 : 1
      if (t === 'Half Day' || t === 'Short Day') a.halfOrShort++
      if (t === 'No Check-Out') a.noCheckout++
      a.workedMins += r.info.workedMins
      a.deductionMins += r.info.deductionMins
    }
    attendance = a
  }
  let tasks: WeekFacts['tasks'] = null
  if (self || can(actor, 'read', 'task')) {
    // RLS shows one's own tasks, those one gave, and (with "See every task") the branch's
    const res = await tx.execute<{ done: number; given: number; open: number; overdue: number; titles: string[] | null }>(sql`
      select
        count(*) filter (where t.status = 'done' and (t.done_at at time zone 'Asia/Kolkata')::date between ${from}::date and ${end}::date)::int as done,
        count(*) filter (where (t.created_at at time zone 'Asia/Kolkata')::date between ${from}::date and ${end}::date)::int as given,
        count(*) filter (where t.status in ('open', 'in_progress'))::int as open,
        count(*) filter (where t.status in ('open', 'in_progress') and t.due_on < ${today}::date)::int as overdue,
        (array_agg(t.title order by t.done_at desc) filter (where t.status = 'done' and (t.done_at at time zone 'Asia/Kolkata')::date between ${from}::date and ${end}::date))[1:8] as titles
      from tasks t where t.assigned_to = ${emp.userId}`)
    const r = res.rows[0]
    tasks = { done: Number(r?.done ?? 0), given: Number(r?.given ?? 0), open: Number(r?.open ?? 0), overdue: Number(r?.overdue ?? 0), doneTitles: r?.titles ?? [] }
  }
  return { from, to, attendance, tasks }
}

// ---- the manager's part --------------------------------------------------------------------------------------------

export type ReviewRow = {
  id: string; userId: string; weekStart: string; reviewerId: string; reviewerName: string | null
  rating: number | null; wentWell: string | null; toImprove: string | null; goalsNext: string | null
  status: 'draft' | 'shared'; sharedAt: string | null; ackAt: string | null; employeeReply: string | null; updatedAt: string
}

function reviewOf(r: typeof weeklyReviews.$inferSelect, names: Map<string, string>): ReviewRow {
  return {
    id: r.id, userId: r.userId, weekStart: String(r.weekStart), reviewerId: r.reviewerId, reviewerName: names.get(r.reviewerId) ?? null,
    rating: r.rating, wentWell: r.wentWell, toImprove: r.toImprove, goalsNext: r.goalsNext,
    status: r.status === 'shared' ? 'shared' : 'draft', sharedAt: iso(r.sharedAt), ackAt: iso(r.ackAt), employeeReply: r.employeeReply, updatedAt: iso(r.updatedAt)!,
  }
}
async function namesOf(tx: Tx, ids: string[]) {
  const u = [...new Set(ids)]
  return new Map(u.length ? (await tx.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, u))).map((x) => [x.id, x.name]) : [])
}

export type SummaryStatus = 'missing' | 'written' | 'draft' | 'shared' | 'acknowledged'
export const statusOf = (report: unknown, review: { status: string; ackAt: string | null } | null): SummaryStatus =>
  review?.ackAt ? 'acknowledged' : review?.status === 'shared' ? 'shared' : review ? 'draft' : report ? 'written' : 'missing'

export type TeamSummaryRow = {
  userId: string; name: string; empCode: string; designation: string | null; department: string | null; branch: string | null
  /** the report's due time (the 8th day 12:00 noon); missing after it: overdue days; sent after it: late days */
  dueAt: string; overdueDays: number; lateDays: number
  report: { id: string; selfRating: number | null; blockers: boolean; submittedAt: string } | null
  review: { status: 'draft' | 'shared'; rating: number | null; ackAt: string | null; reviewerName: string | null } | null
  status: SummaryStatus
}
export type TeamSummary = {
  week: string; thisWeek: string; rows: TeamSummaryRow[]
  stats: { people: number; written: number; summarised: number; shared: number; acknowledged: number; avgSelf: number | null; avgRating: number | null; blockers: number; overdue: number; late: number }
}

/** Everyone of the branch for one week (weeklyreport:read or approve): their report, the manager's summary, the step they are at. */
export async function teamSummary(tx: Tx, actor: Actor, rawWeek?: string | null, only?: Set<string> | null): Promise<TeamSummary> {
  if (!can(actor, 'read', 'weeklyreport') && !can(actor, 'approve', 'weeklyreport')) assertCan(actor, 'read', 'weeklyreport')
  const week = cleanWeek(rawWeek)
  const branch = actor.branchId
  const people = await tx.execute<{ user_id: string; name: string; emp_code: string; designation: string | null; department: string | null; branch: string | null; reports_from: string | null }>(sql`
    select e.user_id, u.name, e.emp_code, e.designation, e.department, b.name as branch, (select rs.reports_from::text from hr_settings rs where rs.branch_id = e.branch_id) as reports_from
    from hr_employees e join users u on u.id = e.user_id left join branches b on b.id = e.branch_id
    where u.deleted_at is null ${branch ? sql`and e.branch_id = ${branch}` : sql``}
      and ((e.is_active and u.is_active and coalesce(e.joining_date, (e.created_at at time zone 'Asia/Kolkata')::date) <= ${week}::date + 6 and (e.exit_date is null or e.exit_date >= ${week}::date))
        or exists (select 1 from weekly_reports w where w.user_id = e.user_id and w.week_start = ${week}))
    order by u.name`)
  if (only) people.rows = people.rows.filter((p) => only.has(p.user_id))
  const ids = people.rows.map((p) => p.user_id)
  const reps = ids.length ? await tx.select().from(weeklyReports).where(and(inArray(weeklyReports.userId, ids), eq(weeklyReports.weekStart, week))) : []
  const revs = ids.length ? await tx.select().from(weeklyReviews).where(and(inArray(weeklyReviews.userId, ids), eq(weeklyReviews.weekStart, week))) : []
  const names = await namesOf(tx, revs.map((r) => r.reviewerId))
  const repBy = new Map(reps.map((r) => [r.userId, r])), revBy = new Map(revs.map((r) => [r.userId, r]))
  const rows: TeamSummaryRow[] = people.rows.map((p) => {
    const rp = repBy.get(p.user_id), rv = revBy.get(p.user_id)
    const report = rp ? { id: rp.id, selfRating: rp.selfRating, blockers: !!rp.blockers, submittedAt: rp.submittedAt.toISOString() } : null
    const review = rv ? { status: (rv.status === 'shared' ? 'shared' : 'draft') as 'draft' | 'shared', rating: rv.rating, ackAt: iso(rv.ackAt), reviewerName: names.get(rv.reviewerId) ?? null } : null
    return { userId: p.user_id, name: p.name, empCode: p.emp_code, designation: p.designation, department: p.department, branch: p.branch, ...(p.reports_from && week < p.reports_from ? { ...reportLateness(week, rp?.submittedAt ?? null), overdueDays: 0, lateDays: 0 } : reportLateness(week, rp?.submittedAt ?? null)), report, review, status: statusOf(report, review) }
  })
  const avg = (xs: (number | null | undefined)[]) => { const v = xs.filter((x): x is number => typeof x === 'number'); return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : null }
  return {
    week, thisWeek: weekStartOf(todayIST()), rows,
    stats: {
      people: rows.length, written: rows.filter((r) => r.report).length, summarised: rows.filter((r) => r.review).length,
      shared: rows.filter((r) => r.review?.status === 'shared').length, acknowledged: rows.filter((r) => r.review?.ackAt).length,
      avgSelf: avg(rows.map((r) => r.report?.selfRating)), avgRating: avg(rows.map((r) => r.review?.rating)), blockers: rows.filter((r) => r.report?.blockers).length,
      overdue: rows.filter((r) => r.overdueDays > 0).length, late: rows.filter((r) => r.lateDays > 0).length,
    },
  }
}

export type PersonWeek = {
  week: string; thisWeek: string
  employee: { userId: string; name: string; empCode: string; designation: string | null; department: string | null; branch: string }
  report: WeeklyReportRow | null; review: ReviewRow | null; facts: WeekFacts; status: SummaryStatus
  /** the weeks before (newest first): the self-rating, the manager's rating and the step reached */
  history: { week: string; selfRating: number | null; rating: number | null; status: SummaryStatus }[]
  /** may the reader write / change the manager's part */
  canWrite: boolean
}

/** One person's week, everything together: for the manager (weeklyreport:read / approve) or the person themself. */
export async function personWeek(tx: Tx, actor: Actor, userId: string, rawWeek?: string | null): Promise<PersonWeek> {
  if (!UUID.test(userId)) throw new Error('Employee not found')
  const self = userId === actor.userId
  if (!self && !can(actor, 'read', 'weeklyreport') && !can(actor, 'approve', 'weeklyreport')) assertCan(actor, 'read', 'weeklyreport')
  const week = cleanWeek(rawWeek)
  const emp = await employeeLite(tx, userId)
  if (!emp || (!self && actor.role !== 'super_admin' && emp.branchId !== actor.branchId)) throw new Error('Employee not found')
  const { rows: reportRows } = await tx.execute<{ id: string }>(sql`select id from weekly_reports where user_id = ${userId} and week_start = ${week}`)
  let report: WeeklyReportRow | null = null
  if (reportRows.length) {
    const r = await tx.execute<{ id: string; done: string; next_plan: string | null; blockers: string | null; submitted_at: string; updated_at: string; reviewed_by: string | null; reviewer: string | null; reviewed_at: string | null; review_note: string | null; self_rating: number | null; highlight: string | null }>(sql`
      select w.id, w.done, w.next_plan, w.blockers, w.submitted_at, w.updated_at, w.reviewed_by, rv.name as reviewer, w.reviewed_at, w.review_note, w.self_rating, w.highlight
      from weekly_reports w left join users rv on rv.id = w.reviewed_by where w.id = ${reportRows[0].id}`)
    const x = r.rows[0]
    report = { id: x.id, userId, name: emp.name, weekStart: week, done: x.done, nextPlan: x.next_plan, blockers: x.blockers, submittedAt: iso(x.submitted_at)!, updatedAt: iso(x.updated_at)!,
      reviewedBy: x.reviewed_by, reviewedByName: x.reviewer, reviewedAt: iso(x.reviewed_at), reviewNote: x.review_note, selfRating: x.self_rating == null ? null : Number(x.self_rating), highlight: x.highlight }
  }
  const [rv] = await tx.select().from(weeklyReviews).where(and(eq(weeklyReviews.userId, userId), eq(weeklyReviews.weekStart, week)))
  const review = rv ? reviewOf(rv, await namesOf(tx, [rv.reviewerId])) : null
  // the weeks before: what each side said, as ratings (RLS: the person sees a manager's rating only once shared)
  const pastReps = await tx.select({ week: weeklyReports.weekStart, selfRating: weeklyReports.selfRating }).from(weeklyReports)
    .where(and(eq(weeklyReports.userId, userId), lte(weeklyReports.weekStart, addDays(week, -7)))).orderBy(desc(weeklyReports.weekStart)).limit(12)
  const pastRevs = await tx.select({ week: weeklyReviews.weekStart, rating: weeklyReviews.rating, status: weeklyReviews.status, ackAt: weeklyReviews.ackAt }).from(weeklyReviews)
    .where(and(eq(weeklyReviews.userId, userId), lte(weeklyReviews.weekStart, addDays(week, -7)))).orderBy(desc(weeklyReviews.weekStart)).limit(12)
  const weeks = [...new Set([...pastReps.map((r) => String(r.week)), ...pastRevs.map((r) => String(r.week))])].sort().reverse().slice(0, 8)
  const history = weeks.map((w) => {
    const a = pastReps.find((r) => String(r.week) === w), b = pastRevs.find((r) => String(r.week) === w)
    return { week: w, selfRating: a?.selfRating ?? null, rating: b?.rating ?? null, status: statusOf(a, b ? { status: b.status, ackAt: iso(b.ackAt) } : null) }
  })
  const recent = week >= addDays(weekStartOf(todayIST()), -7 * REVIEW_WEEKS_BACK)
  return {
    week, thisWeek: weekStartOf(todayIST()),
    employee: { userId, name: emp.name, empCode: emp.empCode, designation: emp.designation, department: emp.department, branch: emp.branch },
    report, review, facts: await weekFacts(tx, actor, emp, week), status: statusOf(report, review), history,
    canWrite: !self && can(actor, 'approve', 'weeklyreport') && !review?.ackAt && recent,
  }
}

const text = (max: number) => z.string().trim().max(max, `At most ${max} letters`).optional().nullable().transform((v) => v || null)
const reviewInput = z.object({
  userId: z.string().regex(UUID, 'Pick an employee'),
  week: z.string(),
  rating: z.coerce.number().int().min(1).max(5).optional().nullable().transform((v) => v || null),
  wentWell: text(4000), toImprove: text(4000), goalsNext: text(4000),
  share: z.boolean().optional(),
})
export type ReviewInput = z.input<typeof reviewInput>

/**
 * The manager writes their part of someone's week (weeklyreport:approve, same branch, never their own): saved as a
 * draft, or shared. Sharing needs a rating and something said; it closes the employee's report. A summary can be
 * changed until the employee has acknowledged it.
 */
export async function saveReview(tx: Tx, actor: Actor, raw: ReviewInput) {
  assertCan(actor, 'approve', 'weeklyreport')
  const v = reviewInput.parse(raw)
  const week = cleanWeek(v.week)
  if (week < addDays(weekStartOf(todayIST()), -7 * REVIEW_WEEKS_BACK)) throw new Error(`A summary can be written for the last ${REVIEW_WEEKS_BACK} weeks only`)
  if (v.userId === actor.userId) throw new Error('You cannot write the summary of your own week')
  const emp = await employeeLite(tx, v.userId)
  if (!emp || (actor.role !== 'super_admin' && emp.branchId !== actor.branchId)) throw new Error('Employee not found')
  if (v.share && (!v.rating || !(v.wentWell || v.toImprove))) throw new Error('To share it, give a rating and write what went well or what to improve')
  const [cur] = await tx.select().from(weeklyReviews).where(and(eq(weeklyReviews.userId, v.userId), eq(weeklyReviews.weekStart, week)))
  if (cur?.ackAt) throw new Error('They have acknowledged this summary, so it can no longer be changed')
  const sharing = !!v.share || cur?.status === 'shared'
  const vals = { rating: v.rating, wentWell: v.wentWell, toImprove: v.toImprove, goalsNext: v.goalsNext, reviewerId: actor.userId, updatedAt: new Date(),
    status: sharing ? 'shared' : 'draft', sharedAt: sharing ? cur?.sharedAt ?? new Date() : null }
  if (sharing && (!v.rating || !(v.wentWell || v.toImprove))) throw new Error('A shared summary needs a rating and what went well or what to improve')
  let id: string
  if (cur) {
    await tx.update(weeklyReviews).set(vals).where(eq(weeklyReviews.id, cur.id))
    id = cur.id
  } else {
    const [r] = await tx.insert(weeklyReviews).values({ userId: v.userId, branchId: emp.branchId, weekStart: week, ...vals }).returning({ id: weeklyReviews.id })
    id = r.id
  }
  // shared: their report of that week is reviewed (closed for changes), as "Mark reviewed" did
  if (sharing) await tx.update(weeklyReports).set({ reviewedBy: actor.userId, reviewedAt: sql`coalesce(${weeklyReports.reviewedAt}, now())` })
    .where(and(eq(weeklyReports.userId, v.userId), eq(weeklyReports.weekStart, week)))
  await audit(tx, actor, { action: cur ? 'update' : 'create', entity: 'weekly_review', entityId: id, after: { userId: v.userId, week, rating: v.rating, status: vals.status } })
  return { id, status: vals.status }
}

/** The employee acknowledges the manager's shared summary of a week, with a reply if they want. */
export async function ackReview(tx: Tx, actor: Actor, p: { week: string; reply?: string | null }) {
  const week = cleanWeek(p.week)
  const [r] = await tx.select().from(weeklyReviews).where(and(eq(weeklyReviews.userId, actor.userId), eq(weeklyReviews.weekStart, week)))
  if (!r || r.status !== 'shared') throw new Error('There is no summary from your manager for this week yet')
  if (r.ackAt) throw new Error('Already acknowledged')
  const reply = String(p.reply ?? '').trim().slice(0, 2000) || null
  await tx.update(weeklyReviews).set({ ackAt: new Date(), employeeReply: reply }).where(eq(weeklyReviews.id, r.id))
  await audit(tx, actor, { action: 'acknowledge', entity: 'weekly_review', entityId: r.id, after: { week, reply: !!reply } })
}

/** One's own manager summaries that were shared, newest first (My HR). */
export async function myReviews(tx: Tx, actor: Actor): Promise<ReviewRow[]> {
  const rows = await tx.select().from(weeklyReviews).where(and(eq(weeklyReviews.userId, actor.userId), eq(weeklyReviews.status, 'shared')))
    .orderBy(desc(weeklyReviews.weekStart)).limit(26)
  const names = await namesOf(tx, rows.map((r) => r.reviewerId))
  return rows.map((r) => reviewOf(r, names))
}

/** One's own facts of this week (My HR). */
export async function myWeekFacts(tx: Tx, actor: Actor): Promise<WeekFacts | null> {
  const emp = await employeeLite(tx, actor.userId)
  return emp ? weekFacts(tx, actor, emp, weekStartOf(todayIST())) : null
}
