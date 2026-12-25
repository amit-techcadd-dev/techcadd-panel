// Staff profile (Users & Staff → a name): everything one person did in a period, by what their roles do (two roles:
// both, combined) - leads and admissions, money they collected (only for a viewer with "See money"), the RM team's
// hand-outs, and for a trainer their classes, syllabus, tests, project help, students' ratings (only with "See class
// ratings") and their students, active and finished. Plus every other thing they did (the log).
// Only "See staff performance" (report:staff: head office and branch managers). A branch sees its own branch's work;
// head office every branch, or the working one. Read with an explicit branch filter.
import { courseAttendance } from '@/modules/academics/course-attendance'
import { sql } from 'drizzle-orm'
import { z } from 'zod'
import { assertCan, can } from '@/lib/auth/permissions'
import { withSystem, withTenant, type Actor } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'
import { trainerIndex } from '@/modules/reports/leaderboards'
import { teamProgress, type TeamRow } from '@/modules/reports/team-progress'

export type Period = { from: string; to: string }
export type ProfileStudent = {
  registrationId: string; name: string; regNo: string; course: string; batch: string | null; start: string | null; end: string | null
  status: string; attendance: number | null; sessions: number; syllabus: number | null; rating: number | null; ratings: number
}
export type StaffProfile = {
  user: { id: string; name: string; email: string; phone: string | null; active: boolean; lastLogin: string | null; joined: string; branch: string | null; roles: string[] }
  show: { leads: boolean; money: boolean; rm: boolean; trainer: boolean; ratings: boolean }
  leads: TeamRow | null
  admissions: { count: number; fees: number | null }
  collected: { count: number; amount: number | null } | null
  rm: { received: number; givenOut: number; returned: number } | null
  trainer: null | {
    sessions: number; studentsTaught: number; attendance: number | null; tests: number; testAvg: number | null; syllabus: number | null
    help: { done: number; byKind: { kind: string; n: number }[] }; rating: { avg: number | null; count: number; low: number } | null; index: number | null
    batches: { id: string; name: string; course: string | null; active: boolean; students: number; covered: number; topics: number; lastClass: string | null }[]
    students: ProfileStudent[]
  }
  activity: { entity: string; action: string; n: number }[]
  recentLeads: { id: string; ref: string; name: string; status: string; at: string }[]
}

const uuid = z.string().uuid()
export const maySeeStaff = (actor: Actor) => can(actor, 'staff', 'report')

/** Opens its own connections one after another (never nested: the pool is small). */
export async function staffProfile(actor: Actor, rawId: string, p: Period): Promise<StaffProfile | null> {
  assertCan(actor, 'staff', 'report')
  const id = uuid.parse(rawId)
  // the viewer must be able to see this person at all (the database keeps a branch to its own staff)
  const [u] = await withTenant(actor, async (tx) => (await tx.execute<{ id: string; name: string; email: string; phone: string | null; is_active: boolean; last_login_at: string | null; created_at: string; branch: string | null }>(sql`
    select u.id, u.name, u.email, u.phone, u.is_active, u.last_login_at::text, u.created_at::text, b.name as branch
    from users u left join branches b on b.id = u.branch_id where u.id = ${id} and u.deleted_at is null`)).rows)
  if (!u) return null
  const leads = (await teamProgress(actor, { ...p, userId: id }))[0] ?? null
  const b = actor.branchId ?? null
  const inB = (col: ReturnType<typeof sql>) => sql`(${b}::uuid is null or ${col} = ${b}::uuid)`
  const inP = (col: ReturnType<typeof sql>) => sql`(${col} at time zone 'Asia/Kolkata')::date between ${p.from}::date and ${p.to}::date`
  const inPd = (col: ReturnType<typeof sql>) => sql`${col} between ${p.from}::date and ${p.to}::date`
  const money = can(actor, 'money', 'report')
  const seeRatings = can(actor, 'read', 'classrating')
  const n = (v: unknown) => Number(v ?? 0)
  const pct = (v: unknown) => (v == null ? null : Math.round(Number(v) * 1000) / 10)

  return withSystem(async (s) => {
    const one = async <T>(q: ReturnType<typeof sql>) => (await s.execute<T & Record<string, unknown>>(q)).rows[0] as T
    const roles = (await s.execute<{ name: string; perms: string[] }>(sql`select r.name, r.permissions as perms from user_roles ur join roles r on r.key = ur.role where ur.user_id = ${id} order by r.name`)).rows
    const perms = new Set(roles.flatMap((r) => r.perms))
    const isSuperUser = (await s.execute(sql`select 1 from user_roles where user_id = ${id} and role = 'super_admin'`)).rows.length > 0
    const has = (x: string) => isSuperUser || perms.has(x)

    // ---- leads and admissions ----
    const adm = await one<{ count: number; fees: number }>(sql`select count(*)::int as count, coalesce(sum(total_fee), 0)::bigint as fees from registrations
      where created_by = ${id} and deleted_at is null and ${inB(sql`branch_id`)} and ${inP(sql`created_at`)}`)
    const col = await one<{ count: number; amount: number }>(sql`select count(*)::int as count, coalesce(sum(amount), 0)::bigint as amount from v_live_payments
      where received_by = ${id} and ${inB(sql`branch_id`)} and ${inP(sql`paid_at`)}`)
    const rmRow = await one<{ received: number; given: number; returned: number }>(sql`select
      count(*) filter (where action in ('transfer_auto', 'transfer_manual') and to_user = ${id})::int as received,
      count(*) filter (where action = 'assigned' and by_user = ${id})::int as given,
      count(*) filter (where action = 'returned' and by_user = ${id})::int as returned
      from lead_handovers where ${inB(sql`branch_id`)} and ${inP(sql`created_at`)}`)
    const recent = (await s.execute<{ id: string; ref: string; name: string; status: string; at: string }>(sql`
      select e.id, e.enquiry_no as ref, trim(p.first_name || ' ' || coalesce(p.last_name, '')) as name, e.status::text as status, e.created_at::text as at
      from enquiries e join persons p on p.id = e.person_id
      where e.deleted_at is null and (e.assigned_to = ${id} or e.created_by = ${id} or e.rm_from = ${id}) and ${inB(sql`e.branch_id`)} and ${inP(sql`e.created_at`)}
      order by e.created_at desc limit 30`)).rows

    // ---- trainer ----
    const batches = (await s.execute<{ id: string; name: string; course: string | null; is_active: boolean; students: number; covered: number; topics: number; last_class: string | null }>(sql`
      select b.id, b.name, co.title as course, b.is_active,
        (select count(*)::int from batch_members m join registrations r on r.id = m.registration_id where m.batch_id = b.id and r.status in ('active', 'on_hold') and r.deleted_at is null) as students,
        -- each student's own course: their ticked topics out of their syllabus, over the batch's students
        (select count(*)::int from batch_members m join registrations r on r.id = m.registration_id join student_topic_marks s on s.registration_id = r.id
          join course_topics ct on ct.id = s.topic_id and ct.course_id = r.course_id where m.batch_id = b.id) as covered,
        (select count(*)::int from batch_members m join registrations r on r.id = m.registration_id join course_topics ct on ct.course_id = r.course_id where m.batch_id = b.id) as topics,
        (select max(cs.session_date)::text from class_sessions cs where cs.batch_id = b.id) as last_class
      from batches b left join courses co on co.id = b.course_id
      where b.trainer_id = ${id} and b.deleted_at is null and ${inB(sql`b.branch_id`)}
      order by b.is_active desc, b.name`)).rows
    let trainer: StaffProfile['trainer'] = null
    if (batches.length || has('teaching:read')) {
      const ids = batches.map((x) => x.id)
      const inBatches = ids.length ? sql`in (${sql.join(ids.map((x) => sql`${x}::uuid`), sql`, `)})` : sql`in (null::uuid)`
      const att = await one<{ sessions: number; taught: number; pct: string | null }>(sql`
        select count(distinct cs.id)::int as sessions, count(distinct a.registration_id) filter (where a.present)::int as taught, avg(a.present::int) as pct
        from class_sessions cs left join attendance a on a.session_id = cs.id where cs.batch_id ${inBatches} and ${inPd(sql`cs.session_date`)}`)
      const tst = await one<{ tests: number; avg: string | null }>(sql`
        select count(distinct t.id)::int as tests, avg(least(a.score::numeric / t.max_score, 1)) as avg
        from tests t left join assessments a on a.test_id = t.id and a.score is not null where t.batch_id ${inBatches} and ${inPd(sql`t.test_date`)}`)
      const active = batches.filter((x) => x.is_active && x.topics > 0)
      const syllabus = active.length ? Math.round((active.reduce((sum, x) => sum + Math.min(x.covered / x.topics, 1), 0) / active.length) * 1000) / 10 : null
      const help = (await s.execute<{ kind: string; n: number }>(sql`select kind, count(*)::int as n from help_requests
        where chosen_trainer_id = ${id} and status = 'done' and ${inP(sql`updated_at`)} group by kind order by 2 desc`)).rows
      const helpDone = help.reduce((sum, h) => sum + h.n, 0)
      const rating = seeRatings ? await one<{ avg: string | null; count: number; low: number }>(sql`
        select round(avg(c.stars), 1)::text as avg, count(*)::int as count, count(*) filter (where c.stars < 4)::int as low from class_ratings c
        where c.registration_id in (select m.registration_id from batch_members m where m.batch_id ${inBatches}) and ${inPd(sql`c.day`)}`) : null
      const students = (await s.execute<{ id: string; name: string; reg_no: string; course: string; batch: string | null; start: string | null; end: string | null; status: string; sessions: number; present: number; covered: number; topics: number; rating: string | null; ratings: number }>(sql`
        select r.id, trim(p.first_name || ' ' || coalesce(p.last_name, '')) as name, r.reg_no, coalesce(co.title, r.custom_course_title, d.name) as course,
          string_agg(distinct bt.name, ', ') as batch, coalesce(r.joining_date, r.enrollment_date)::text as start, r.expected_end_date::text as end, r.status::text as status,
          (select count(*)::int from attendance a join class_sessions cs on cs.id = a.session_id where a.registration_id = r.id and cs.batch_id ${inBatches}) as sessions,
          (select count(*)::int from attendance a join class_sessions cs on cs.id = a.session_id where a.registration_id = r.id and cs.batch_id ${inBatches} and a.present) as present,
          (select count(*)::int from student_topic_marks x join course_topics ct on ct.id = x.topic_id and ct.course_id = r.course_id where x.registration_id = r.id) as covered,
          (select count(*)::int from course_topics ct where ct.course_id = r.course_id) as topics,
          ${seeRatings ? sql`(select round(avg(c.stars), 1)::text from class_ratings c where c.registration_id = r.id)` : sql`null::text`} as rating,
          ${seeRatings ? sql`(select count(*)::int from class_ratings c where c.registration_id = r.id)` : sql`0`} as ratings
        from batch_members m join batches bt on bt.id = m.batch_id join registrations r on r.id = m.registration_id join persons p on p.id = r.person_id
          left join courses co on co.id = r.course_id left join departments d on d.id = r.department_id
        where m.batch_id ${inBatches} and r.deleted_at is null
        group by r.id, p.first_name, p.last_name, co.title, d.name
        order by r.status, p.first_name limit 1000`)).rows
      const attendance = pct(att.pct), testAvg = pct(tst.avg)
      trainer = {
        sessions: n(att.sessions), studentsTaught: n(att.taught), attendance, tests: n(tst.tests), testAvg, syllabus,
        help: { done: helpDone, byKind: help },
        rating: rating ? { avg: rating.avg ? Number(rating.avg) : null, count: n(rating.count), low: n(rating.low) } : null,
        index: batches.length ? trainerIndex({ attendance, testAvg, syllabus, helpDone }) : null,
        batches: batches.map((x) => ({ id: x.id, name: x.name, course: x.course, active: x.is_active, students: x.students, covered: x.covered, topics: x.topics, lastClass: x.last_class })),
        students: students.map((r) => ({
          registrationId: r.id, name: r.name, regNo: r.reg_no, course: r.course, batch: r.batch, start: r.start, end: r.end, status: r.status,
          attendance: r.sessions ? Math.round((r.present / r.sessions) * 100) : null, sessions: r.sessions,
          syllabus: r.topics ? Math.min(100, Math.round((r.covered / r.topics) * 100)) : null, rating: r.rating ? Number(r.rating) : null, ratings: r.ratings,
        })),
      }
    }

    // ---- everything else they did (the log) ----
    const activity = (await s.execute<{ entity: string; action: string; n: number }>(sql`select entity, action, count(*)::int as n from audit_logs
      where user_id = ${id} and ${inB(sql`branch_id`)} and ${inP(sql`at`)} group by 1, 2 order by 3 desc limit 40`)).rows

    const leadsWork = has('call:read') || has('enquiry:read') || has('lead:read') || !!leads
    return {
      user: { id: u.id, name: u.name, email: u.email, phone: u.phone, active: u.is_active, lastLogin: u.last_login_at, joined: u.created_at, branch: u.branch, roles: roles.map((r) => r.name) },
      show: { leads: leadsWork, money, rm: has('lead:assign') || n(rmRow.received) + n(rmRow.given) > 0, trainer: !!trainer, ratings: seeRatings },
      leads,
      admissions: { count: n(adm.count), fees: money ? n(adm.fees) : null },
      collected: has('fee:create') || n(col.count) > 0 ? { count: n(col.count), amount: money ? n(col.amount) : null } : null,
      rm: { received: n(rmRow.received), givenOut: n(rmRow.given), returned: n(rmRow.returned) },
      trainer, activity,
      recentLeads: recent.map((r) => ({ id: r.id, ref: r.ref, name: r.name, status: r.status, at: new Date(r.at).toISOString() })),
    }
  })
}

// ---- one student, as the profile opens them (a trainer's student) ----

export type StudentProgress = {
  student: { registrationId: string; name: string; regNo: string; course: string; branch: string; status: string; start: string | null; end: string | null; batches: { name: string; trainer: string | null }[] }
  attendance: { sessions: number; present: number; pct: number | null; days: { date: string; batch: string; present: boolean; topic: string | null }[] }
  syllabus: { module: string | null; title: string; coveredOn: string | null; doneByStudent: boolean }[]
  tests: { date: string; title: string; score: number | null; max: number }[]
  ratings: { day: string; stars: number; remark: string | null }[] | null
  help: { at: string; kind: string; title: string; status: string; trainer: string | null }[]
  history: { at: string; what: string; by: string | null; note: string | null }[]
}

/** Everything about one student's course: batches and trainers, attendance day by day, syllabus, tests, ratings, help, status history. */
export async function studentProgress(actor: Actor, rawId: string): Promise<StudentProgress | null> {
  assertCan(actor, 'staff', 'report')
  const id = uuid.parse(rawId)
  // the viewer must be able to see this student (their branch, or head office)
  const [r] = await withTenant(actor, async (tx) => (await tx.execute<{ id: string; name: string; reg_no: string; course: string; branch: string; status: string; start: string | null; end: string | null; course_id: string | null }>(sql`
    select r.id, trim(p.first_name || ' ' || coalesce(p.last_name, '')) as name, r.reg_no, coalesce(co.title, r.custom_course_title, d.name) as course, b.name as branch,
      r.status::text as status, coalesce(r.joining_date, r.enrollment_date)::text as start, r.expected_end_date::text as end, r.course_id
    from registrations r join persons p on p.id = r.person_id join branches b on b.id = r.branch_id
      left join courses co on co.id = r.course_id left join departments d on d.id = r.department_id where r.id = ${id}`)).rows)
  if (!r) return null
  const seeRatings = can(actor, 'read', 'classrating')
  return withSystem(async (s) => {
    const batches = (await s.execute<{ name: string; trainer: string | null }>(sql`select b.name, u.name as trainer from batch_members m join batches b on b.id = m.batch_id left join users u on u.id = b.trainer_id where m.registration_id = ${id} order by b.name`)).rows
    const days = (await s.execute<{ date: string; batch: string; present: boolean; topic: string | null }>(sql`
      select cs.session_date::text as date, b.name as batch, a.present, cs.topic from attendance a join class_sessions cs on cs.id = a.session_id join batches b on b.id = cs.batch_id
      where a.registration_id = ${id} and cs.session_date >= (select coalesce(r.joining_date, r.enrollment_date) from registrations r where r.id = ${id}) order by cs.session_date desc limit 400`)).rows
    const present = days.filter((d) => d.present).length
    const whole = (await courseAttendance(s, [id])).get(id)
    const syllabus = (await s.execute<{ module: string | null; title: string; covered_on: string | null; done: boolean }>(sql`
      select ct.module, ct.title,
        (select min(vt.covered_on)::text from v_trainer_topics vt where vt.registration_id = ${id} and vt.topic_id = ct.id) as covered_on,
        exists (select 1 from student_topics st where st.registration_id = ${id} and st.topic_id = ct.id) as done
      from course_topics ct where ct.course_id = ${r.course_id}::uuid order by ct.sort_order, ct.title`)).rows
    const tests = (await s.execute<{ date: string; title: string; score: number | null; max: number }>(sql`
      select t.test_date::text as date, t.title, a.score, t.max_score as max from tests t join batch_members m on m.batch_id = t.batch_id
        left join assessments a on a.test_id = t.id and a.registration_id = ${id}
      where m.registration_id = ${id} order by t.test_date desc limit 100`)).rows
    const ratings = seeRatings ? (await s.execute<{ day: string; stars: number; remark: string | null }>(sql`select day::text, stars, remark from class_ratings where registration_id = ${id} order by day desc limit 200`)).rows : null
    const help = (await s.execute<{ at: string; kind: string; title: string; status: string; trainer: string | null }>(sql`
      select h.created_at::text as at, h.kind, h.title, h.status, u.name as trainer from help_requests h left join users u on u.id = h.chosen_trainer_id
      where h.registration_id = ${id} order by h.created_at desc limit 100`)).rows
    const history = (await s.execute<{ at: string; from: string | null; to: string; by: string | null; note: string | null }>(sql`
      select ev.at::text, ev.from_status::text as from, ev.to_status::text as to, u.name as by, ev.note from registration_events ev left join users u on u.id = ev.by_user
      where ev.registration_id = ${id} order by ev.at desc limit 200`)).rows
    return {
      student: { registrationId: r.id, name: r.name, regNo: r.reg_no, course: r.course, branch: r.branch, status: r.status, start: r.start, end: r.end, batches },
      // the whole course so far (course-attendance.ts): a class day not marked counts as not present
      attendance: whole ? { sessions: whole.classDays, present: whole.presentDays, pct: whole.classDays ? whole.pct : null, days } : { sessions: days.length, present, pct: days.length ? Math.round((present / days.length) * 100) : null, days },
      syllabus: syllabus.map((x) => ({ module: x.module, title: x.title, coveredOn: x.covered_on, doneByStudent: x.done })),
      tests, ratings,
      help: help.map((h) => ({ ...h, at: new Date(h.at).toISOString() })),
      history: history.map((h) => ({ at: new Date(h.at).toISOString(), what: h.from ? `${h.from.replace('_', ' ')} → ${h.to.replace('_', ' ')}` : `Registered (${h.to.replace('_', ' ')})`, by: h.by, note: h.note })),
    }
  })
}

export const todayPeriod = (): Period => { const t = todayIST(); return { from: `${t.slice(0, 8)}01`, to: t } }
