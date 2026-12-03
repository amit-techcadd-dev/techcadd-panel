// Trainers overview (the Trainers page and the students cards on the dashboard), for the academic managers.
//   - a branch's Academic Manager: every student and trainer of their branch (offline and online)
//   - the Online Academic Manager (students limited to the Online mode, with "Online students"): only the online
//     students and online batches, of every branch, with a line per branch
//   - head office: everything (one line per branch when working from no branch)
// The database rules decide which students, batches and classes a person can see; this only counts them.
// "Taking classes" = marked present at least once in the period; a trainer's classes are the classes they took
// (their own batches' classes, less the days a stand-in took them, plus the days they stood in elsewhere).
import { sql } from 'drizzle-orm'
import { z } from 'zod'
import { assertCan, can } from '@/lib/auth/permissions'
import type { Actor, Tx } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'
import { courseAttendance } from '@/modules/academics/course-attendance'

export type BoardPeriod = 'month' | 'last-month' | '30d' | 'all'
export const isBoardPeriod = (p: unknown): p is BoardPeriod => p === 'month' || p === 'last-month' || p === '30d' || p === 'all'

/** Only online students and batches: someone limited to the Online mode who runs online batches (not head office). */
export const onlineOnly = (actor: Actor) =>
  actor.role !== 'super_admin' && can(actor, 'online', 'batch') && !!actor.perms?.includes('registration:modeonline')
  && !actor.perms?.includes('registration:modeoffline') && !actor.perms?.includes('registration:modehybrid')

/** Whose students the Students list (and its cards) holds, as `r` = registrations: the branch's own (a student shared
 * INTO the branch for some classes is not one of its registrations), or every branch's online students for the Online
 * Academic Manager, as on their dashboard (the database limits them to what they may see). */
export const studentListScope = (actor: Actor) => (onlineOnly(actor) ? sql`true` : sql`(app_branch() is null or r.branch_id = app_branch())`)

const add = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10)
function periodRange(p: BoardPeriod, today = todayIST()): { from: string | null; to: string } {
  if (p === 'all') return { from: null, to: today }
  if (p === '30d') return { from: add(today, -29), to: today }
  const first = `${today.slice(0, 8)}01`
  if (p === 'last-month') { const end = add(first, -1); return { from: `${end.slice(0, 8)}01`, to: end } }
  return { from: first, to: today }
}

export type StudentCounts = { total: number; active: number; online: number; hold: number; taking: number; trainers: number }
export type BranchLine = StudentCounts & { branchId: string; branch: string }
export type TrainerLine = {
  id: string; name: string; branch: string | null
  total: number; active: number; onlineAssigned: number; offlineAssigned: number
  offlineClasses: number; onlineClasses: number
  /** average stars of their students' ratings in the period (with the ratings tick) */
  rating: number | null; ratings: number
}

// the students this view is about (the database has already limited them to what the person can see)
const studentScope = (only: boolean) => sql`r.status <> 'transferred' ${only ? sql`and r.id in (select app_online_students())` : sql``}`
const tookClass = (from: string | null, to: string) =>
  sql`exists (select 1 from attendance a where a.registration_id = r.id and a.present and a.session_date <= ${to}::date and (${from}::date is null or a.session_date >= ${from}::date))`

/** The dashboard cards: total, active, online, on hold, taking classes (this month), and trainers teaching them. */
export async function studentCounts(tx: Tx, actor: Actor): Promise<StudentCounts> {
  const only = onlineOnly(actor)
  const { from, to } = periodRange('month')
  const [r] = (await tx.execute<Record<keyof StudentCounts, number>>(sql`
    select count(*)::int as total, count(*) filter (where r.status = 'active')::int as active,
      count(*) filter (where r.id in (select app_online_students()))::int as online,
      count(*) filter (where r.status = 'on_hold')::int as hold,
      count(*) filter (where r.status = 'active' and ${tookClass(from, to)})::int as taking,
      (select count(distinct b.trainer_id)::int from batches b where b.is_active and b.trainer_id is not null ${only ? sql`and b.is_online` : sql``}
        and (${actor.role === 'super_admin' && !actor.branchId} or ${only} or b.branch_id = ${actor.branchId ?? null}::uuid)) as trainers
    from registrations r where r.status <> 'transferred'
      -- the Online Academic Manager: the online students, and the students of the batches they teach themselves (as on Students)
      and (${!only} or r.id in (select app_online_students()) or r.id in (select app_taught_students()))
      and (${actor.role !== 'super_admin' || !actor.branchId} or r.branch_id = ${actor.branchId ?? null}::uuid)`)).rows
  const n = (v: unknown) => Number(v ?? 0)
  return { total: n(r?.total), active: n(r?.active), online: n(r?.online), hold: n(r?.hold), taking: n(r?.taking), trainers: n(r?.trainers) }
}

export type TrainerBoard = {
  period: BoardPeriod; from: string | null; to: string; online: boolean; showRatings: boolean
  counts: StudentCounts & { taking: number }
  branches: BranchLine[] | null
  trainers: TrainerLine[]
}

export async function trainerBoard(tx: Tx, actor: Actor, period: BoardPeriod = 'month'): Promise<TrainerBoard> {
  assertCan(actor, 'details', 'batch')
  const only = onlineOnly(actor)
  const { from, to } = periodRange(period)
  const showRatings = can(actor, 'details', 'classrating') || can(actor, 'read', 'classrating')
  // head office working in a branch: that branch only
  const branchPick = actor.role === 'super_admin' && actor.branchId ? sql`and r.branch_id = ${actor.branchId}::uuid` : sql``
  const batchPick = only ? sql`and b.is_online` : actor.role === 'super_admin' && actor.branchId ? sql`and b.branch_id = ${actor.branchId}::uuid` : sql``
  const n = (v: unknown) => Number(v ?? 0)

  // a line per branch: the online manager, and head office over every branch
  const perBranch = only || (actor.role === 'super_admin' && !actor.branchId)
  const lines = (await tx.execute<{ branch_id: string; branch: string; total: number; active: number; online: number; hold: number; taking: number; trainers: number }>(sql`
    select r.branch_id, br.name as branch, count(*)::int as total, count(*) filter (where r.status = 'active')::int as active,
      count(*) filter (where r.id in (select app_online_students()))::int as online,
      count(*) filter (where r.status = 'on_hold')::int as hold,
      count(*) filter (where r.status = 'active' and ${tookClass(from, to)})::int as taking,
      (select count(distinct b.trainer_id)::int from batch_members m join batches b on b.id = m.batch_id join registrations x on x.id = m.registration_id
        where x.branch_id = r.branch_id and b.is_active and b.trainer_id is not null ${batchPick}) as trainers
    from registrations r join branches br on br.id = r.branch_id
    where ${studentScope(only)} ${branchPick}
    group by r.branch_id, br.name order by br.name`)).rows
  const branches: BranchLine[] = lines.map((l) => ({ branchId: l.branch_id, branch: l.branch, total: n(l.total), active: n(l.active), online: n(l.online), hold: n(l.hold), taking: n(l.taking), trainers: n(l.trainers) }))

  const trainers = (await tx.execute<{ id: string; name: string; branch: string | null; total: number; active: number; online_assigned: number; offline_assigned: number; offline_classes: number; online_classes: number; rating: string | null; ratings: number }>(sql`
    with mine as (
      select b.trainer_id, b.is_online, m.registration_id, r.status
      from batches b join batch_members m on m.batch_id = b.id join registrations r on r.id = m.registration_id
      where b.is_active and b.trainer_id is not null and r.status <> 'transferred' ${batchPick}
    ), taught as (
      select coalesce(s.stand_in_id, b.trainer_id) as trainer_id, b.is_online, count(*)::int as n
      from class_sessions s join batches b on b.id = s.batch_id
      where s.session_date <= ${to}::date and (${from}::date is null or s.session_date >= ${from}::date) ${batchPick}
        and coalesce(s.stand_in_id, b.trainer_id) is not null
      group by 1, 2
    ), ids as (select trainer_id from mine union select trainer_id from taught)
    select u.id, u.name, (select br.name from branches br where br.id = u.branch_id) as branch,
      (select count(distinct registration_id)::int from mine where mine.trainer_id = u.id) as total,
      (select count(distinct registration_id)::int from mine where mine.trainer_id = u.id and status = 'active') as active,
      (select count(distinct registration_id)::int from mine where mine.trainer_id = u.id and is_online) as online_assigned,
      (select count(distinct registration_id)::int from mine where mine.trainer_id = u.id and not is_online) as offline_assigned,
      coalesce((select sum(n)::int from taught t where t.trainer_id = u.id and not t.is_online), 0) as offline_classes,
      coalesce((select sum(n)::int from taught t where t.trainer_id = u.id and t.is_online), 0) as online_classes,
      ${showRatings ? sql`(select round(avg(c.stars), 1)::text from class_ratings c where c.registration_id in (select registration_id from mine where mine.trainer_id = u.id)
          and c.day <= ${to}::date and (${from}::date is null or c.day >= ${from}::date))` : sql`null::text`} as rating,
      ${showRatings ? sql`(select count(*)::int from class_ratings c where c.registration_id in (select registration_id from mine where mine.trainer_id = u.id)
          and c.day <= ${to}::date and (${from}::date is null or c.day >= ${from}::date))` : sql`0`} as ratings
    from users u where u.id in (select trainer_id from ids)
    order by u.name`)).rows

  const counts = branches.reduce<StudentCounts>((a, b) => ({ total: a.total + b.total, active: a.active + b.active, online: a.online + b.online, hold: a.hold + b.hold, taking: a.taking + b.taking, trainers: 0 }),
    { total: 0, active: 0, online: 0, hold: 0, taking: 0, trainers: 0 })
  counts.trainers = trainers.length
  return {
    period, from, to, online: only, showRatings, counts,
    branches: perBranch ? branches : null,
    trainers: trainers.map((t) => ({ id: t.id, name: t.name, branch: t.branch, total: n(t.total), active: n(t.active), onlineAssigned: n(t.online_assigned), offlineAssigned: n(t.offline_assigned),
      offlineClasses: n(t.offline_classes), onlineClasses: n(t.online_classes), rating: t.rating ? Number(t.rating) : null, ratings: n(t.ratings) })),
  }
}

// ---- one trainer: their students in full ---------------------------------------------------------------------------

export type TrainerStudent = {
  registrationId: string; regNo: string; name: string; branch: string; status: string; course: string | null
  batches: string; online: boolean
  syllabus: { covered: number; total: number; pct: number }
  attendance: { pct: number; present: number; classDays: number }
  lastPresent: string | null; expectedEnd: string | null
  rating: { avg: number | null; count: number; low: number } | null
  flags: { text: string; tone: 'red' | 'amber' }[]
}
export type TrainerDetail = {
  id: string; name: string; branch: string | null
  classes: { online: number; offline: number }
  students: TrainerStudent[]
}

export async function trainerDetail(tx: Tx, actor: Actor, trainerId: string, period: BoardPeriod = 'month'): Promise<TrainerDetail | null> {
  assertCan(actor, 'details', 'batch')
  const id = z.string().uuid().parse(trainerId)
  const only = onlineOnly(actor)
  const { from, to } = periodRange(period)
  const today = todayIST()
  const showRatings = can(actor, 'details', 'classrating') || can(actor, 'read', 'classrating')
  const batchPick = only ? sql`and b.is_online` : actor.role === 'super_admin' && actor.branchId ? sql`and b.branch_id = ${actor.branchId}::uuid` : sql``
  const [u] = (await tx.execute<{ id: string; name: string; branch: string | null }>(sql`
    select u.id, u.name, (select br.name from branches br where br.id = u.branch_id) as branch from users u where u.id = ${id}`)).rows
  if (!u) return null
  const [cl] = (await tx.execute<{ online: number; offline: number }>(sql`
    select count(*) filter (where b.is_online)::int as online, count(*) filter (where not b.is_online)::int as offline
    from class_sessions s join batches b on b.id = s.batch_id
    where coalesce(s.stand_in_id, b.trainer_id) = ${id} and s.session_date <= ${to}::date and (${from}::date is null or s.session_date >= ${from}::date) ${batchPick}`)).rows
  const rows = (await tx.execute<{ id: string; reg_no: string; name: string; branch: string; status: string; course: string | null; batches: string; online: boolean
    total: number; covered: number; last_present: string | null; expected_end: string | null; joined: string; r_avg: string | null; r_count: number; r_low: number }>(sql`
    with mine as (
      select m.registration_id, string_agg(b.name, ', ' order by b.name) as batches, bool_or(b.is_online) as online
      from batches b join batch_members m on m.batch_id = b.id
      where b.is_active and b.trainer_id = ${id} ${batchPick}
      group by m.registration_id
    )
    select r.id, r.reg_no, trim(p.first_name || ' ' || coalesce(p.last_name, '')) as name, br.name as branch, r.status::text as status,
      coalesce(co.title, r.custom_course_title) as course, mine.batches, mine.online,
      (select count(*)::int from course_topics t where t.course_id = r.course_id) as total,
      (select count(distinct vt.topic_id)::int from v_trainer_topics vt join course_topics t on t.id = vt.topic_id and t.course_id = r.course_id where vt.registration_id = r.id) as covered,
      (select max(a.session_date)::text from attendance a where a.registration_id = r.id and a.present) as last_present,
      r.expected_end_date::text as expected_end, coalesce(r.joining_date, r.enrollment_date)::text as joined,
      ${showRatings ? sql`(select round(avg(c.stars), 1)::text from class_ratings c where c.registration_id = r.id and c.day <= ${to}::date and (${from}::date is null or c.day >= ${from}::date))` : sql`null::text`} as r_avg,
      ${showRatings ? sql`(select count(*)::int from class_ratings c where c.registration_id = r.id and c.day <= ${to}::date and (${from}::date is null or c.day >= ${from}::date))` : sql`0`} as r_count,
      ${showRatings ? sql`(select count(*)::int from class_ratings c where c.registration_id = r.id and c.stars < 4 and c.day <= ${to}::date and (${from}::date is null or c.day >= ${from}::date))` : sql`0`} as r_low
    from mine join registrations r on r.id = mine.registration_id join persons p on p.id = r.person_id join branches br on br.id = r.branch_id
      left join courses co on co.id = r.course_id
    where r.status <> 'transferred'
    order by (r.status = 'active') desc, name`)).rows
  const att = await courseAttendance(tx, rows.map((r) => r.id))
  const n = (v: unknown) => Number(v ?? 0)
  const students = rows.map((r): TrainerStudent => {
    const a = att.get(r.id) ?? { pct: 0, presentDays: 0, classDays: 0 }
    const total = n(r.total), covered = Math.min(n(r.covered), total)
    const syllabus = { covered, total, pct: total ? Math.round((100 * covered) / total) : 0 }
    const rating = showRatings ? { avg: r.r_avg ? Number(r.r_avg) : null, count: n(r.r_count), low: n(r.r_low) } : null
    const active = r.status === 'active'
    const flags: TrainerStudent['flags'] = []
    if (r.status === 'on_hold') flags.push({ text: 'On hold', tone: 'amber' })
    if (r.status === 'discontinued') flags.push({ text: 'Discontinued', tone: 'red' })
    if (active && a.classDays >= 5 && a.pct < 75) flags.push({ text: `Attendance ${a.pct}% (under 75%)`, tone: a.pct < 50 ? 'red' : 'amber' })
    if (active && r.joined <= add(today, -14) && (!r.last_present || r.last_present < add(today, -14)))
      flags.push({ text: r.last_present ? 'No class attended in 14 days' : 'Never attended a class', tone: 'red' })
    if (!total) flags.push({ text: 'No syllabus in the panel for this course', tone: 'amber' })
    else if (active && !covered && r.joined <= add(today, -14)) flags.push({ text: 'Syllabus not started', tone: 'amber' })
    if (active && r.expected_end && r.expected_end < today && syllabus.pct < 100) flags.push({ text: 'Course end date passed, syllabus not complete', tone: 'red' })
    if (rating?.low) flags.push({ text: `Rated a class under 4 stars (${rating.low}×)`, tone: 'red' })
    return { registrationId: r.id, regNo: r.reg_no, name: r.name, branch: r.branch, status: r.status, course: r.course, batches: r.batches, online: !!r.online,
      syllabus, attendance: { pct: a.pct, present: a.presentDays, classDays: a.classDays }, lastPresent: r.last_present, expectedEnd: r.expected_end, rating, flags }
  })
  return { id: u.id, name: u.name, branch: u.branch, classes: { online: n(cl?.online), offline: n(cl?.offline) }, students }
}
