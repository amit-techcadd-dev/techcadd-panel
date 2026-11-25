// Weekly reports (migration 0131; self-rating and highlight 0138 - the manager's part is modules/hr/weekly.ts): everyone with an active HR profile writes one a week (what was done, what is next,
// what is in the way), until it is reviewed. "See everyone's" (weeklyreport:read) shows the branch's and who has not
// written theirs; "Review" (weeklyreport:approve) marks a report seen with a note - never one's own.
import { and, eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import { audit } from '@/lib/audit'
import { assertCan } from '@/lib/auth/permissions'
import { hrEmployees, weeklyReports } from '@/lib/db/schema'
import type { Actor, Tx } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'
import { reportLateness, weekStartOf } from './days'

export type WeeklyReportRow = {
  id: string; userId: string; name: string; weekStart: string; done: string; nextPlan: string | null; blockers: string | null
  submittedAt: string; updatedAt: string; reviewedBy: string | null; reviewedByName: string | null; reviewedAt: string | null; reviewNote: string | null
  /** the employee's own view of the week, 1-5 (migration 0138), and their win of the week */
  selfRating: number | null; highlight: string | null
}

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null)
const isMonday = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && weekStartOf(d) === d
/** The Monday of the week before. */
const prevWeek = (w: string) => { const d = new Date(`${w}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - 7); return d.toISOString().slice(0, 10) }

async function rows(tx: Tx, where: ReturnType<typeof sql>, limit = 500): Promise<WeeklyReportRow[]> {
  const res = await tx.execute<{ id: string; user_id: string; name: string; week_start: string; done: string; next_plan: string | null; blockers: string | null; submitted_at: string; updated_at: string; reviewed_by: string | null; reviewer: string | null; reviewed_at: string | null; review_note: string | null; self_rating: number | null; highlight: string | null }>(sql`
    select w.id, w.user_id, u.name, w.week_start::text as week_start, w.done, w.next_plan, w.blockers, w.submitted_at, w.updated_at,
      w.reviewed_by, rv.name as reviewer, w.reviewed_at, w.review_note, w.self_rating, w.highlight
    from weekly_reports w join users u on u.id = w.user_id left join users rv on rv.id = w.reviewed_by
    where ${where} order by w.week_start desc, u.name limit ${limit}`)
  return res.rows.map((r) => ({
    id: r.id, userId: r.user_id, name: r.name, weekStart: r.week_start, done: r.done, nextPlan: r.next_plan, blockers: r.blockers,
    submittedAt: iso(r.submitted_at)!, updatedAt: iso(r.updated_at)!, reviewedBy: r.reviewed_by, reviewedByName: r.reviewer, reviewedAt: iso(r.reviewed_at), reviewNote: r.review_note,
    selfRating: r.self_rating == null ? null : Number(r.self_rating), highlight: r.highlight,
  }))
}

/** This week's report (if written) and the earlier ones of the person asking. */
export type LastWeekDue = { week: string; report: WeeklyReportRow | null; dueAt: string; overdueDays: number; lateDays: number }
export async function myReports(tx: Tx, actor: Actor): Promise<{ week: string; current: WeeklyReportRow | null; history: WeeklyReportRow[]; lastWeek: LastWeekDue }> {
  const week = weekStartOf(todayIST())
  const mine = await rows(tx, sql`w.user_id = ${actor.userId}`, 27)
  const last = prevWeek(week), lastRow = mine.find((r) => r.weekStart === last) ?? null
  // last week's report: due this Monday 12:00 noon (still writable this week, counted late after the deadline)
  const from = (await tx.execute<{ f: string | null }>(sql`select rs.reports_from::text as f from hr_employees e join hr_settings rs on rs.branch_id = e.branch_id where e.user_id = ${actor.userId}`)).rows[0]?.f ?? null
  const late = reportLateness(last, lastRow?.submittedAt ?? null)
  const lastWeek: LastWeekDue = { week: last, report: lastRow, ...(from && last < from ? { ...late, overdueDays: 0, lateDays: 0 } : late) }
  return { week, current: mine.find((r) => r.weekStart === week) ?? null, history: mine.filter((r) => r.weekStart !== week).slice(0, 26), lastWeek }
}

const reportInput = z.object({
  week: z.string(),
  done: z.string().trim().min(3, 'Write what you did this week (at least a few words)').max(8000),
  nextPlan: z.string().trim().max(8000).optional().nullable(),
  blockers: z.string().trim().max(8000).optional().nullable(),
  selfRating: z.coerce.number().int().min(1, 'Rate your week from 1 to 5').max(5, 'Rate your week from 1 to 5').optional().nullable(),
  highlight: z.string().trim().max(2000).optional().nullable(),
})
export type ReportInput = z.input<typeof reportInput>

/**
 * Writes or changes one's own report of this week (or of last week, for a late one). Only people with an active HR
 * profile write reports; a report already reviewed is closed.
 */
export async function saveMyReport(tx: Tx, actor: Actor, raw: ReportInput) {
  const input = reportInput.parse(raw)
  const week = weekStartOf(todayIST())
  if (!isMonday(input.week) || (input.week !== week && input.week !== prevWeek(week))) throw new Error('A report can be written for this week or last week only')
  const [emp] = await tx.select({ branchId: hrEmployees.branchId, isActive: hrEmployees.isActive }).from(hrEmployees).where(eq(hrEmployees.userId, actor.userId))
  if (!emp || !emp.isActive) throw new Error('Weekly reports are written by employees with an HR profile; ask HR to add yours')
  const [cur] = await tx.select().from(weeklyReports).where(and(eq(weeklyReports.userId, actor.userId), eq(weeklyReports.weekStart, input.week)))
  const v = { done: input.done, nextPlan: input.nextPlan || null, blockers: input.blockers || null, selfRating: input.selfRating || null, highlight: input.highlight || null }
  // the manager's summary shared with them closes the week (RLS shows one's own summary only once shared)
  const shared = (await tx.execute(sql`select 1 from weekly_reviews where user_id = ${actor.userId} and week_start = ${input.week} and status = 'shared'`)).rows.length > 0
  if (cur) {
    if (cur.reviewedAt || shared) throw new Error('This report has been reviewed, so it can no longer be changed')
    await tx.update(weeklyReports).set({ ...v, updatedAt: new Date() }).where(eq(weeklyReports.id, cur.id))
    await audit(tx, actor, { action: 'update', entity: 'weekly_report', entityId: cur.id })
    return { id: cur.id }
  }
  if (shared) throw new Error('Your manager has already written and shared this week’s summary, so the week is closed')
  const [r] = await tx.insert(weeklyReports).values({ userId: actor.userId, branchId: emp.branchId, weekStart: input.week, ...v }).returning({ id: weeklyReports.id })
  await audit(tx, actor, { action: 'create', entity: 'weekly_report', entityId: r.id, after: { week: input.week } })
  return { id: r.id }
}

export type TeamWeek = { week: string; reports: WeeklyReportRow[]; missing: { userId: string; name: string; empCode: string; designation: string | null }[] }

/** A week's reports of the branch (head office over all branches: every one), and the active employees with none. */
export async function teamWeek(tx: Tx, actor: Actor, rawWeek?: string | null): Promise<TeamWeek> {
  assertCan(actor, 'read', 'weeklyreport')
  const week = rawWeek && isMonday(rawWeek) ? rawWeek : weekStartOf(todayIST())
  const branch = actor.branchId
  const reports = await rows(tx, sql`w.week_start = ${week} ${branch ? sql`and w.branch_id = ${branch}` : sql``}`, 2000)
  const res = await tx.execute<{ user_id: string; name: string; emp_code: string; designation: string | null }>(sql`
    select e.user_id, u.name, e.emp_code, e.designation from hr_employees e join users u on u.id = e.user_id
    where e.is_active and u.is_active and u.deleted_at is null ${branch ? sql`and e.branch_id = ${branch}` : sql``}
      and (e.joining_date is null or e.joining_date <= ${week}::date + 6)
      and not exists (select 1 from weekly_reports w where w.user_id = e.user_id and w.week_start = ${week})
    order by u.name`)
  return { week, reports, missing: res.rows.map((r) => ({ userId: r.user_id, name: r.name, empCode: r.emp_code, designation: r.designation })) }
}

/** Marks a report seen with a note for the person (not one's own). Reviewing again changes the note. */
export async function reviewReport(tx: Tx, actor: Actor, id: string, note: string) {
  assertCan(actor, 'approve', 'weeklyreport')
  const [r] = await tx.select().from(weeklyReports).where(eq(weeklyReports.id, id))
  if (!r) throw new Error('Report not found')
  if (r.userId === actor.userId) throw new Error('You cannot review your own report')
  if (actor.role !== 'super_admin' && r.branchId !== actor.branchId) throw new Error('This report belongs to another branch')
  const text = String(note ?? '').trim().slice(0, 2000) || null
  await tx.update(weeklyReports).set({ reviewedBy: actor.userId, reviewedAt: new Date(), reviewNote: text }).where(eq(weeklyReports.id, id))
  await audit(tx, actor, { action: 'review', entity: 'weekly_report', entityId: id, after: { note: text } })
}
