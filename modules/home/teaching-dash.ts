// The teaching dashboard: the day's work of a trainer and of an academic manager, in the order it happens.
//   1. today's classes: which meet, which are marked (a holiday says so)
//   2. classes of the last 7 days whose attendance was never marked
//   3. students who need a batch (manager), batches that need a trainer (manager)
//   4. students absent 3 classes in a row (call them before they drop out)
//   5. projects waiting for the trainer's approval, students ready for "Course complete"
//   6. requests waiting (trainers' requests for the manager; the trainer's own requests for them)
// Whose batches:
//   - a trainer: the batches they teach, and the one they stand in for today
//   - a branch's Academic Manager: the branch's batches; its online batches too, unless an Online Academic Manager
//     covers the branch (then they are that manager's work)
//   - the Online Academic Manager: the online batches of every branch, and the batches they teach themselves
//   - head office: every batch of the branch they work in (all branches when none)
// The database rules still limit every row to what the person may see.
import { sql, type SQL } from 'drizzle-orm'
import { can } from '@/lib/auth/permissions'
import type { Actor, Tx } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'

const addDaysIST = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10)
import { onlineOnly } from '@/modules/academics/trainer-board'
import { onlineCovered } from '@/modules/academics/online-cover'
import { trainerAskCounts } from '@/modules/academics/trainer-asks'

export type TeachClass = {
  id: string; name: string; trainer: string | null; trainerId: string | null; time: string | null; online: boolean; branch: string | null
  students: number; marked: boolean; present: number; holiday: string | null; mine: boolean
}
export type TeachDash = {
  manager: boolean; teaches: boolean; online: boolean; today: string
  classes: TeachClass[]
  missed: { batchId: string; batch: string; trainer: string | null; day: string; mine: boolean }[]
  noBatch: { total: number; rows: { id: string; name: string; regNo: string; course: string; since: string; branch: string | null }[] } | null
  noTrainer: { id: string; name: string; students: number }[] | null
  absent: { registrationId: string; name: string; regNo: string; batchId: string; batch: string; trainer: string | null; last: string; mine: boolean }[]
  projects: number
  ready: { registrationId: string; name: string; regNo: string; batchId: string; batch: string; mine: boolean }[]
  asks: { time: number; complete: number; mineTime: number; mineComplete: number }
  help: number
  trainers: { id: string | null; name: string; classes: number; marked: number; holidays: number }[] | null
}

const t12 = (t: string | null) => { if (!t) return null; const [h, m] = t.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}` }

/** Who sees the teaching dashboard: whoever teaches (My Classes) or runs batches. */
export const hasTeachDash = (actor: Actor) => can(actor, 'read', 'teaching') || can(actor, 'all', 'batch')

export async function teachingDash(tx: Tx, actor: Actor): Promise<TeachDash> {
  const me = actor.userId
  const today = todayIST()
  const manager = can(actor, 'all', 'batch')
  const online = manager && onlineOnly(actor)
  const headAll = actor.role === 'super_admin' && !actor.branchId
  // a branch manager leaves the online batches to the Online Academic Manager who covers the branch
  const covered = manager && !online && actor.role !== 'super_admin' ? await onlineCovered(tx, actor.branchId) : false
  const standingIn = sql`exists (select 1 from class_sessions s where s.batch_id = b.id and s.stand_in_id = ${me} and s.session_date = ${today}::date)`
  const scope: SQL = !manager
    ? sql`(b.trainer_id = ${me} or ${standingIn})`
    : online
      ? sql`(b.is_online or b.trainer_id = ${me} or ${standingIn})`
      : sql`((${headAll} or b.branch_id = ${actor.branchId ?? null}::uuid or b.trainer_id = ${me} or ${standingIn}) and (${!covered} or not b.is_online or b.trainer_id = ${me}))`
  const sb = sql`select b.* from batches b where b.is_active and b.deleted_at is null and ${scope}`
  const mineOf = sql`(sb.trainer_id = ${me} or exists (select 1 from class_sessions s where s.batch_id = sb.id and s.stand_in_id = ${me} and s.session_date = ${today}::date))`

  // 1. today's classes
  const classes = (await tx.execute<{ id: string; name: string; trainer: string | null; trainer_id: string | null; start: string | null; end: string | null; timing: string | null
    online: boolean; branch: string | null; students: number; marked: boolean; present: number; holiday: string | null; mine: boolean }>(sql`
    with sb as (${sb})
    select sb.id, sb.name, coalesce(si.name, u.name) as trainer, sb.trainer_id, to_char(sb.start_time, 'HH24:MI') as start, to_char(sb.end_time, 'HH24:MI') as end, sb.timing,
      sb.is_online as online, case when ${online || headAll} then (select br.name from branches br where br.id = sb.branch_id) end as branch,
      (select count(*)::int from batch_members m join registrations r on r.id = m.registration_id where m.batch_id = sb.id and r.status = 'active' and m.joined_at::date <= ${today}::date) as students,
      exists (select 1 from class_sessions s join attendance a on a.session_id = s.id where s.batch_id = sb.id and s.session_date = ${today}::date) as marked,
      (select count(*)::int from class_sessions s join attendance a on a.session_id = s.id where s.batch_id = sb.id and s.session_date = ${today}::date and a.present) as present,
      app_class_holiday(sb.id, ${today}::date) as holiday, ${mineOf} as mine
    from sb left join users u on u.id = sb.trainer_id
    left join lateral (select x.name from class_sessions s join users x on x.id = s.stand_in_id where s.batch_id = sb.id and s.session_date = ${today}::date) si on true
    where extract(isodow from ${today}::date)::int = any(coalesce(sb.days, '{}')) and (sb.start_date is null or sb.start_date <= ${today}::date)
    order by sb.start_time nulls last, sb.name`)).rows

  // 2. the last 7 days: class days (not holidays) with students and no attendance
  const from = addDaysIST(today, -7), until = addDaysIST(today, -1)
  const missed = (await tx.execute<{ batch_id: string; batch: string; trainer: string | null; day: string; mine: boolean }>(sql`
    with sb as (${sb})
    select sb.id as batch_id, sb.name as batch, u.name as trainer, d::date::text as day, ${mineOf} as mine
    from sb left join users u on u.id = sb.trainer_id
    cross join generate_series(${from}::date, ${until}::date, interval '1 day') d
    where extract(isodow from d)::int = any(coalesce(sb.days, '{}'))
      and d::date >= greatest(coalesce(sb.start_date, sb.created_at::date), sb.created_at::date)
      and exists (select 1 from batch_members m join registrations r on r.id = m.registration_id where m.batch_id = sb.id and r.status = 'active' and m.joined_at::date <= d::date)
      and not exists (select 1 from class_sessions s join attendance a on a.session_id = s.id where s.batch_id = sb.id and s.session_date = d::date)
      and app_class_holiday(sb.id, d::date) is null
    order by d desc, sb.name limit 40`)).rows

  // 3. students who need a batch (active, in no running batch) and batches that need a trainer: the manager's work
  let noBatch: TeachDash['noBatch'] = null
  let noTrainer: TeachDash['noTrainer'] = null
  if (manager) {
    const who = online
      ? sql`r.id in (select app_online_students())`
      : sql`(${headAll} or r.branch_id = ${actor.branchId ?? null}::uuid) and (${!covered} or r.id not in (select app_online_students()))`
    const nb = (await tx.execute<{ id: string; name: string; reg_no: string; course: string; since: string; branch: string | null; total: number }>(sql`
      select r.id, trim(p.first_name || ' ' || coalesce(p.last_name, '')) as name, r.reg_no, coalesce(c.title, r.custom_course_title, d.name) as course,
        coalesce(r.joining_date, r.enrollment_date)::text as since, case when ${online || headAll} then br.name end as branch, count(*) over ()::int as total
      from registrations r join persons p on p.id = r.person_id join departments d on d.id = r.department_id left join courses c on c.id = r.course_id
        join branches br on br.id = r.branch_id
      where r.status = 'active' and r.deleted_at is null and ${who}
        and not exists (select 1 from batch_members m join batches b on b.id = m.batch_id where m.registration_id = r.id and b.is_active and b.deleted_at is null)
      order by coalesce(r.joining_date, r.enrollment_date), r.reg_no limit 8`)).rows
    noBatch = { total: Number(nb[0]?.total ?? 0), rows: nb.map((x) => ({ id: x.id, name: x.name, regNo: x.reg_no, course: x.course, since: x.since, branch: x.branch })) }
    noTrainer = (await tx.execute<{ id: string; name: string; students: number }>(sql`
      with sb as (${sb})
      select sb.id, sb.name, (select count(*)::int from batch_members m where m.batch_id = sb.id) as students from sb where sb.trainer_id is null order by sb.name`)).rows
  }

  // 4. absent the last 3 classes marked for them (not on leave), still active
  const absent = (await tx.execute<{ registration_id: string; name: string; reg_no: string; batch_id: string; batch: string; trainer: string | null; last: string; mine: boolean }>(sql`
    with sb as (${sb})
    select r.id as registration_id, trim(p.first_name || ' ' || coalesce(p.last_name, '')) as name, r.reg_no, sb.id as batch_id, sb.name as batch, u.name as trainer, z.last::text as last, ${mineOf} as mine
    from sb join batch_members m on m.batch_id = sb.id join registrations r on r.id = m.registration_id join persons p on p.id = r.person_id
      left join users u on u.id = sb.trainer_id
      join lateral (select count(*) filter (where not y.present and not y.on_leave)::int as off, count(*)::int as n, max(y.session_date) filter (where y.present) as last
        from (select a.present, a.on_leave, s.session_date from attendance a join class_sessions s on s.id = a.session_id
              where s.batch_id = sb.id and a.registration_id = r.id order by s.session_date desc limit 3) y) z on true
    where r.status = 'active' and z.n = 3 and z.off = 3
    order by sb.name, name limit 30`)).rows

  // 5. projects waiting for approval, and students ready for "Course complete" (attendance, syllabus, project done)
  const proj = (await tx.execute<{ n: number }>(sql`
    with sb as (${sb})
    select count(distinct a.id)::int as n from assessments a join batch_members m on m.registration_id = a.registration_id join sb on sb.id = m.batch_id
      join registrations r on r.id = a.registration_id
    where a.kind = 'capstone' and a.approved_at is null and r.status = 'active'`)).rows[0]
  const ready = (await tx.execute<{ registration_id: string; name: string; reg_no: string; batch_id: string; batch: string; mine: boolean }>(sql`
    with sb as (${sb})
    select distinct on (r.id) r.id as registration_id, trim(p.first_name || ' ' || coalesce(p.last_name, '')) as name, r.reg_no, sb.id as batch_id, sb.name as batch, ${mineOf} as mine
    from sb join batch_members m on m.batch_id = sb.id join registrations r on r.id = m.registration_id join persons p on p.id = r.person_id
      join v_certificate_eligibility e on e.registration_id = r.id
    where r.status = 'active' and e.sessions_total > 0 and e.attendance_pct >= e.min_attendance_pct and e.capstone_ok and e.syllabus_done
      and not exists (select 1 from course_complete_requests q where q.registration_id = r.id)
    order by r.id, sb.name limit 30`)).rows

  // 6. requests and help
  const asks = manager || can(actor, 'update', 'registration') ? await trainerAskCounts(tx, actor) : { time: 0, complete: 0 }
  const own = (await tx.execute<{ t: number; c: number }>(sql`select
      (select count(*)::int from class_time_requests where requested_by = ${me} and status = 'pending') as t,
      (select count(*)::int from course_complete_requests where requested_by = ${me} and status = 'open') as c`)).rows[0]
  const help = (await tx.execute<{ n: number }>(sql`select count(*)::int as n from help_requests q where q.status = 'open'
      and not exists (select 1 from help_offers o where o.request_id = q.id and o.trainer_id = ${me})`)).rows[0]

  // do they teach a batch themselves (a manager who also trains)
  const teaches = (await tx.execute<{ t: boolean }>(sql`select exists (select 1 from batches b where b.is_active and b.deleted_at is null and b.trainer_id = ${me}) as t`)).rows[0]?.t === true

  // the manager: each trainer's day
  const trainers = manager ? Object.values(classes.reduce<Record<string, NonNullable<TeachDash['trainers']>[number]>>((acc, c) => {
    const k = c.trainer_id ?? 'none'
    acc[k] ??= { id: c.trainer_id, name: c.trainer ?? 'No trainer yet', classes: 0, marked: 0, holidays: 0 }
    if (c.holiday) acc[k].holidays++
    else { acc[k].classes++; if (c.marked) acc[k].marked++ }
    return acc
  }, {})).sort((a, b) => (a.classes - a.marked === b.classes - b.marked ? a.name.localeCompare(b.name) : (b.classes - b.marked) - (a.classes - a.marked))) : null

  return {
    manager, teaches, online, today,
    classes: classes.map((c) => ({ id: c.id, name: c.name, trainer: c.trainer, trainerId: c.trainer_id, time: c.start ? `${t12(c.start)}${c.end ? ` – ${t12(c.end)}` : ''}` : c.timing, online: c.online, branch: c.branch,
      students: Number(c.students), marked: !!c.marked, present: Number(c.present), holiday: c.holiday, mine: !!c.mine })),
    missed: missed.map((m) => ({ batchId: m.batch_id, batch: m.batch, trainer: m.trainer, day: m.day, mine: !!m.mine })),
    noBatch, noTrainer,
    absent: absent.map((a) => ({ registrationId: a.registration_id, name: a.name, regNo: a.reg_no, batchId: a.batch_id, batch: a.batch, trainer: a.trainer, last: a.last, mine: !!a.mine })),
    projects: Number(proj?.n ?? 0),
    ready: ready.map((r) => ({ registrationId: r.registration_id, name: r.name, regNo: r.reg_no, batchId: r.batch_id, batch: r.batch, mine: !!r.mine })),
    asks: { time: asks.time, complete: asks.complete, mineTime: Number(own?.t ?? 0), mineComplete: Number(own?.c ?? 0) },
    help: Number(help?.n ?? 0),
    trainers,
  }
}
