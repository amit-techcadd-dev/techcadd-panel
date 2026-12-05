// Master classes: a special class (title, instructor, date and time, online link or venue) for the students a filter
// picks. The filter has three parts, each one, several or all (empty = all): branches (locations), courses
// (technologies) and trainers (the students in a batch of that trainer); plus the students' status (active by default).
// A student is picked when ONE of their registrations passes all three. Head office picks any branches; a branch
// makes them for its own students only.
// Students see the classes picked for them in their portal (tab "Master classes") and press "I'm interested" to book a
// seat; the online link shows once they have booked. "Send WhatsApp" queues the AiSensy invitation
// (lib/notify/whatsapp.ts → master_class) for every picked student who has not booked yet, once per class and number.
import { sql, type SQL } from 'drizzle-orm'
import { z } from 'zod'
import { audit } from '@/lib/audit'
import { assertCan, can } from '@/lib/auth/permissions'
import { notifications } from '@/lib/db/schema'
import { withSystem, withTenant, type Actor, type Tx } from '@/lib/db/withTenant'
import { waParams, waText } from '@/lib/notify/whatsapp'
import { waOn } from '@/modules/notifications/whatsapp-events'

export const MC_MODES = { online: 'Online', offline: 'At the branch', hybrid: 'Online and at the branch' } as const
export type McMode = keyof typeof MC_MODES
export const MC_STATUSES = { active: 'Active', on_hold: 'On hold', completed: 'Course completed' } as const
export type McStatus = keyof typeof MC_STATUSES
/** The most one WhatsApp send goes to. */
export const MC_MAX_SEND = 5000

const uuid = z.string().uuid()
const isSuper = (a: Actor) => a.role === 'super_admin'

const filterInput = z.object({
  branchIds: z.array(uuid).max(200).default([]),
  courseIds: z.array(uuid).max(500).default([]),
  trainerIds: z.array(uuid).max(500).default([]),
  statuses: z.array(z.enum(['active', 'on_hold', 'completed'])).min(1, 'Pick at least one student status').default(['active', 'on_hold']),
})
export type McFilterInput = z.input<typeof filterInput>
type McFilter = z.output<typeof filterInput>

const classInput = filterInput.extend({
  title: z.string().trim().min(3, 'Give the master class a title').max(150),
  instructor: z.string().trim().min(2, 'Who takes the class?').max(120),
  about: z.string().trim().max(3000).nullish(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick the date'),
  time: z.string().regex(/^\d{2}:\d{2}$/, 'Pick the time'),
  durationMin: z.coerce.number().int().min(5, 'At least 5 minutes').max(1440),
  mode: z.enum(['online', 'offline', 'hybrid']),
  venue: z.string().trim().max(300).nullish(),
  link: z.string().trim().max(500).nullish().refine((v) => !v || /^https?:\/\/\S+$/i.test(v), 'The link must start with https://'),
  seats: z.coerce.number().int().min(1).max(100000).nullish(),
})
export type McInput = z.input<typeof classInput>

/** A branch's own staff always make them for their own branch; head office for the branches picked (none = every one). */
const branchesFor = (actor: Actor, picked: string[]) => (isSuper(actor) ? picked : actor.branchId ? [actor.branchId] : [])

const ids = (list: string[]) => sql`array[${sql.join(list.map((x) => sql`${x}`), sql`, `)}]::uuid[]`
const texts = (list: string[]) => sql`array[${sql.join(list.map((x) => sql`${x}`), sql`, `)}]::text[]`

/**
 * Whether registration `r` passes a filter, as SQL. `f` either the columns of a stored class (alias) or a filter typed
 * in the form (values). Trainer: the registration is in a batch (not deleted) that trainer teaches.
 */
function matchSql(f: { alias: string } | McFilter): SQL {
  if ('alias' in f) {
    const c = (x: string) => sql.raw(`${f.alias}.${x}`)
    return sql`(cardinality(${c('branch_ids')}) = 0 or r.branch_id = any(${c('branch_ids')}))
      and (cardinality(${c('course_ids')}) = 0 or r.course_id = any(${c('course_ids')}))
      and (cardinality(${c('trainer_ids')}) = 0 or exists (select 1 from batch_members bm join batches bt on bt.id = bm.batch_id
        where bm.registration_id = r.id and bt.deleted_at is null and bt.trainer_id = any(${c('trainer_ids')})))
      and r.status::text = any(${c('statuses')})`
  }
  return sql`${f.branchIds.length ? sql`r.branch_id = any(${ids(f.branchIds)})` : sql`true`}
    and ${f.courseIds.length ? sql`r.course_id = any(${ids(f.courseIds)})` : sql`true`}
    and ${f.trainerIds.length ? sql`exists (select 1 from batch_members bm join batches bt on bt.id = bm.batch_id
      where bm.registration_id = r.id and bt.deleted_at is null and bt.trainer_id = any(${ids(f.trainerIds)}))` : sql`true`}
    and r.status::text = any(${texts(f.statuses)})`
}

// ---- the panel ---------------------------------------------------------------------------------------------------

export type McOptions = {
  /** branchIds: the branches with students in the course (the form shows only those of the branches picked) */
  courses: { id: string; title: string; department: string; branchIds: string[] }[]
  /** branchIds: the branches whose batches the trainer teaches */
  trainers: { id: string; name: string; branches: string; branchIds: string[] }[]
}

/** What the filter offers: approved courses, and the trainers who teach a batch (a branch: its own). */
export async function masterClassOptions(tx: Tx, actor: Actor): Promise<McOptions> {
  assertCan(actor, 'read', 'masterclass')
  const courses = (await tx.execute<{ id: string; title: string; department: string; branch_ids: string[] }>(sql`
    select c.id, c.title, d.name as department,
      array(select distinct r.branch_id::text from registrations r where r.course_id = c.id and r.status in ('active', 'on_hold', 'completed')) as branch_ids
    from courses c join departments d on d.id = c.department_id
    where c.is_active and c.status = 'approved' and c.deleted_at is null and c.merged_into is null order by d.name, c.title`)).rows
    .map((c) => ({ id: c.id, title: c.title, department: c.department, branchIds: c.branch_ids }))
    // a branch makes them for its own students: its own courses only
    .filter((c) => isSuper(actor) || (!!actor.branchId && c.branchIds.includes(actor.branchId)))
  const trainers = (await tx.execute<{ id: string; name: string; branches: string; branchIds: string[] }>(sql`
    select u.id, u.name, string_agg(distinct br.name, ', ') as branches, array_agg(distinct br.id::text) as "branchIds"
    from batches bt join users u on u.id = bt.trainer_id join branches br on br.id = bt.branch_id
    where bt.deleted_at is null and bt.is_active ${isSuper(actor) ? sql`` : sql`and bt.branch_id = ${actor.branchId}::uuid`}
    group by u.id, u.name order by u.name`)).rows
  return { courses, trainers }
}

/** How many students a filter picks (one per person), and the first few names. */
export async function previewAudience(tx: Tx, actor: Actor, raw: McFilterInput): Promise<{ total: number; sample: string[] }> {
  assertCan(actor, 'read', 'masterclass')
  const f = filterInput.parse(raw)
  f.branchIds = branchesFor(actor, f.branchIds)
  const rows = (await tx.execute<{ name: string; n: number }>(sql`
    with picked as (select distinct r.person_id from registrations r where ${matchSql(f)})
    select trim(p.first_name || ' ' || coalesce(p.last_name, '')) as name, count(*) over ()::int as n
    from picked x join persons p on p.id = x.person_id where p.deleted_at is null order by p.first_name limit 6`)).rows
  return { total: rows[0]?.n ?? 0, sample: rows.map((r) => r.name) }
}

export type MasterClass = {
  id: string; title: string; instructor: string; about: string | null; startsAt: string; durationMin: number; mode: McMode
  venue: string | null; link: string | null; seats: number | null; isOpen: boolean
  branchIds: string[]; courseIds: string[]; trainerIds: string[]; statuses: McStatus[]
  /** the filter in words */
  branchNames: string[]; courseNames: string[]; trainerNames: string[]
  madeBy: string | null; maker: string | null; mine: boolean
  /** students the filter picks now (those this login can see), and seats booked (this login's branch, all for head office) */
  audience: number; booked: number
  sentAt: string | null; sentCount: number
}

/** The master classes, the coming ones first: head office's and the branch's own. */
export async function listMasterClasses(tx: Tx, actor: Actor): Promise<MasterClass[]> {
  assertCan(actor, 'read', 'masterclass')
  const rows = (await tx.execute<{
    id: string; title: string; instructor: string; about: string | null; starts_at: string; duration_min: number; mode: McMode; venue: string | null; link: string | null
    seats: number | null; is_open: boolean; branch_ids: string[]; course_ids: string[]; trainer_ids: string[]; statuses: McStatus[]; branch_id: string | null
    branch_names: string[]; course_names: string[]; trainer_names: string[]; made_by: string | null; maker: string | null; audience: number; booked: number; sent_at: string | null; sent_count: number
  }>(sql`
    select mc.id, mc.title, mc.instructor, mc.about, mc.starts_at::text, mc.duration_min, mc.mode, mc.venue, mc.link, mc.seats, mc.is_open,
      mc.branch_ids::text[] as branch_ids, mc.course_ids::text[] as course_ids, mc.trainer_ids::text[] as trainer_ids, mc.statuses, mc.branch_id,
      array(select b.name from branches b where b.id = any(mc.branch_ids) order by b.name) as branch_names,
      array(select c.title from courses c where c.id = any(mc.course_ids) order by c.title) as course_names,
      array(select u.name from users u where u.id = any(mc.trainer_ids) order by u.name) as trainer_names,
      mb.name as made_by, coalesce(mk.name, 'Head office') as maker,
      (select count(distinct r.person_id)::int from registrations r where ${matchSql({ alias: 'mc' })}) as audience,
      (select count(*)::int from master_class_seats s where s.master_class_id = mc.id) as booked,
      mc.sent_at::text, mc.sent_count
    from master_classes mc left join users mb on mb.id = mc.created_by left join branches mk on mk.id = mc.branch_id
    where mc.deleted_at is null
    order by (mc.starts_at + make_interval(mins => mc.duration_min) < now()), case when mc.starts_at >= now() then mc.starts_at end asc, mc.starts_at desc
    limit 200`)).rows
  return rows.map((r) => ({
    id: r.id, title: r.title, instructor: r.instructor, about: r.about, startsAt: new Date(r.starts_at).toISOString(), durationMin: r.duration_min, mode: r.mode,
    venue: r.venue, link: r.link, seats: r.seats, isOpen: r.is_open, branchIds: r.branch_ids, courseIds: r.course_ids, trainerIds: r.trainer_ids, statuses: r.statuses,
    branchNames: r.branch_names, courseNames: r.course_names, trainerNames: r.trainer_names, madeBy: r.made_by, maker: r.maker,
    mine: isSuper(actor) || (!!r.branch_id && r.branch_id === actor.branchId), audience: r.audience, booked: r.booked,
    sentAt: r.sent_at ? new Date(r.sent_at).toISOString() : null, sentCount: r.sent_count,
  }))
}

/** A class this login may change: head office any, a branch its own. */
async function own(tx: Tx, actor: Actor, id: string) {
  const [mc] = (await tx.execute<{ id: string; title: string; branch_id: string | null; starts_at: string }>(sql`
    select id, title, branch_id, starts_at::text from master_classes where id = ${uuid.parse(id)} and deleted_at is null`)).rows
  if (!mc) throw new Error('Master class not found')
  if (!isSuper(actor) && mc.branch_id !== actor.branchId) throw new Error('Only head office changes a master class it made')
  await tx.execute(sql`select 1 from master_classes where id = ${mc.id} for update`)
  return mc
}

/** Makes (id null) or changes a master class. */
export async function saveMasterClass(tx: Tx, actor: Actor, id: string | null, raw: McInput) {
  assertCan(actor, id ? 'update' : 'create', 'masterclass')
  const v = classInput.parse(raw)
  if (v.mode !== 'online' && !v.venue) throw new Error('Where is it held? Write the venue (e.g. Mohali branch, Seminar hall)')
  const branchIds = branchesFor(actor, v.branchIds)
  if (!isSuper(actor) && !branchIds.length) throw new Error('Pick the branch first (top left)')
  const startsAt = new Date(`${v.date}T${v.time}:00+05:30`)
  if (Number.isNaN(startsAt.getTime())) throw new Error('Pick a valid date and time')
  const values = sql`title = ${v.title}, instructor = ${v.instructor}, about = ${v.about || null}, starts_at = ${startsAt.toISOString()}::timestamptz,
    duration_min = ${v.durationMin}, mode = ${v.mode}, venue = ${v.venue || null}, link = ${v.link || null}, seats = ${v.seats ?? null},
    branch_ids = ${branchIds.length ? ids(branchIds) : sql`'{}'::uuid[]`}, course_ids = ${v.courseIds.length ? ids(v.courseIds) : sql`'{}'::uuid[]`},
    trainer_ids = ${v.trainerIds.length ? ids(v.trainerIds) : sql`'{}'::uuid[]`}, statuses = ${texts(v.statuses)}, updated_at = now()`
  const after = { title: v.title, instructor: v.instructor, startsAt: startsAt.toISOString(), branchIds, courseIds: v.courseIds, trainerIds: v.trainerIds, statuses: v.statuses }
  if (id) {
    await own(tx, actor, id)
    await tx.execute(sql`update master_classes set ${values} where id = ${id}`)
    await audit(tx, actor, { action: 'update', entity: 'master_class', entityId: id, after })
    return { id }
  }
  if (startsAt.getTime() < Date.now() - 3600_000) throw new Error('That date and time has passed')
  const [row] = (await tx.execute<{ id: string }>(sql`
    insert into master_classes (branch_id, title, instructor, starts_at, created_by) values (${isSuper(actor) ? null : actor.branchId}, ${v.title}, ${v.instructor}, ${startsAt.toISOString()}::timestamptz, ${actor.userId})
    returning id`)).rows
  await tx.execute(sql`update master_classes set ${values} where id = ${row.id}`)
  await audit(tx, actor, { action: 'create', entity: 'master_class', entityId: row.id, after })
  return { id: row.id }
}

/** Opens or closes booking (students then see it, but cannot press "I'm interested"). */
export async function setMasterClassOpen(tx: Tx, actor: Actor, id: string, open: boolean) {
  assertCan(actor, 'update', 'masterclass')
  await own(tx, actor, id)
  await tx.execute(sql`update master_classes set is_open = ${open}, updated_at = now() where id = ${id}`)
  await audit(tx, actor, { action: 'update', entity: 'master_class', entityId: id, after: { isOpen: open } })
}

/** To the Recycle Bin (30 days). */
export async function removeMasterClass(tx: Tx, actor: Actor, id: string) {
  assertCan(actor, 'delete', 'masterclass')
  const mc = await own(tx, actor, id)
  // the row must stay visible to the statement that hides it (policy not_deleted), as the Recycle Bin does
  await tx.execute(sql`select set_config('app.show_deleted', 'on', true)`)
  await tx.execute(sql`update master_classes set deleted_at = now(), deleted_by = ${actor.userId} where id = ${mc.id}`)
  await tx.execute(sql`select set_config('app.show_deleted', '', true)`)
  await audit(tx, actor, { action: 'delete', entity: 'master_class', entityId: mc.id, before: { title: mc.title } })
}

export type McSeat = { name: string; regNo: string; branch: string; course: string | null; phone: string | null; at: string }

/** The students who booked a seat (a branch: its own students). Phone numbers need Registrations → Personal details. */
export async function masterClassSeats(tx: Tx, actor: Actor, id: string): Promise<McSeat[]> {
  assertCan(actor, 'read', 'masterclass')
  const pii = can(actor, 'pii', 'registration')
  const rows = (await tx.execute<{ name: string; reg_no: string; branch: string; course: string | null; phone: string | null; at: string }>(sql`
    select trim(p.first_name || ' ' || coalesce(p.last_name, '')) as name, r.reg_no, b.name as branch, coalesce(co.title, r.custom_course_title, d.name) as course,
      p.phone, s.created_at::text as at
    from master_class_seats s join registrations r on r.id = s.registration_id join persons p on p.id = s.person_id join branches b on b.id = r.branch_id
      left join courses co on co.id = r.course_id left join departments d on d.id = r.department_id
    where s.master_class_id = ${uuid.parse(id)} order by s.created_at`)).rows
  return rows.map((r) => ({ name: r.name, regNo: r.reg_no, branch: r.branch, course: r.course, phone: pii ? r.phone : null, at: new Date(r.at).toISOString() }))
}

/** "Saturday, 12 Dec 2026, 4:00 pm" (India time). */
export const mcWhen = (iso: string) => new Date(iso).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })
const whereWords = (mode: McMode, venue: string | null) =>
  mode === 'online' ? 'Online (the link is in your student panel)' : mode === 'hybrid' ? `${venue ?? 'Your branch'} or online` : venue ?? 'Your branch'

/**
 * Queues the WhatsApp invitation for every student the class picks who has not booked a seat yet: one per mobile
 * number, never twice for the same class (pressing it again only reaches students added since). Returns how many.
 */
export async function sendMasterClassWhatsApp(tx: Tx, actor: Actor, id: string, origin: string) {
  assertCan(actor, 'whatsapp', 'masterclass')
  await own(tx, actor, id)
  const [mc] = (await tx.execute<{ title: string; instructor: string; starts_at: string; mode: McMode; venue: string | null; ended: boolean }>(sql`
    select title, instructor, starts_at::text, mode, venue, starts_at + make_interval(mins => duration_min) < now() as ended from master_classes where id = ${id}`)).rows
  if (mc.ended) throw new Error('This master class is over')
  const rows = (await tx.execute<{ person_id: string; branch_id: string; registration_id: string; phone: string; first_name: string; n: number }>(sql`
    with picked as (
      select distinct on (right(regexp_replace(p.phone, '\\D', '', 'g'), 10)) p.id as person_id, r.branch_id, r.id as registration_id, p.phone, p.first_name
      from master_classes mc join registrations r on ${matchSql({ alias: 'mc' })} join persons p on p.id = r.person_id
      where mc.id = ${id} and p.deleted_at is null and length(regexp_replace(coalesce(p.phone, ''), '\\D', '', 'g')) >= 10
        and not exists (select 1 from master_class_seats s where s.master_class_id = mc.id and s.person_id = p.id)
      order by right(regexp_replace(p.phone, '\\D', '', 'g'), 10), r.created_at desc
    )
    select *, count(*) over ()::int as n from picked limit ${MC_MAX_SEND + 1}`)).rows
  if (!rows.length) throw new Error('Nobody to send to: no student this class is for has a mobile number, or they have all booked already')
  if (rows.length > MC_MAX_SEND) throw new Error(`This class is for more than ${MC_MAX_SEND.toLocaleString('en-IN')} students; one send can go to at most that many. Narrow its students.`)
  // WhatsApp on, and this message not switched off (head office's, or a branch's own account)
  const on = new Map<string, boolean>()
  for (const b of new Set(rows.map((r) => r.branch_id))) on.set(b, await waOn('master_class', b))
  const go = rows.filter((r) => on.get(r.branch_id))
  if (!go.length) throw new Error('WhatsApp is off, or “Master class invitation” is switched off (Settings → WhatsApp & SMS)')
  const vars = { title: mc.title, instructor: mc.instructor, when: mcWhen(mc.starts_at), where: whereWords(mc.mode, mc.venue), link: `${origin}/?tab=masterclass` }
  let queued = 0
  for (let i = 0; i < go.length; i += 500) {
    const done = await tx.insert(notifications).values(go.slice(i, i + 500).map((r) => {
      const params = waParams('master_class', { ...vars, first_name: r.first_name })
      return {
        branchId: r.branch_id, personId: r.person_id, registrationId: r.registration_id, channel: 'whatsapp' as const, template: 'master_class',
        toAddress: r.phone, body: waText('master_class', params), params, dedupeKey: `wa:master_class:${id}:${r.phone.replace(/\D/g, '').slice(-10)}`,
      }
    })).onConflictDoNothing({ target: notifications.dedupeKey }).returning({ id: notifications.id })
    queued += done.length
  }
  await tx.execute(sql`update master_classes set sent_at = now(), sent_count = sent_count + ${queued} where id = ${id}`)
  await audit(tx, actor, { action: 'create', entity: 'master_class_whatsapp', entityId: id, after: { queued, picked: rows.length, off: rows.length - go.length } })
  return { queued, already: go.length - queued, off: rows.length - go.length }
}

// ---- the student portal ------------------------------------------------------------------------------------------

export type MyMasterClass = {
  id: string; title: string; instructor: string; about: string | null; startsAt: string; durationMin: number; mode: McMode; venue: string | null
  /** the online link: only once the student has booked */
  link: string | null
  booked: boolean; open: boolean; over: boolean; live: boolean; seatsLeft: number | null
}

type MyRow = {
  id: string; title: string; instructor: string; about: string | null; starts_at: string; duration_min: number; mode: McMode; venue: string | null; link: string | null
  seats: number | null; is_open: boolean; booked: boolean; over: boolean; live: boolean
}

/** The classes picked for this student (any of their registrations), from yesterday on. Runs under the student's rule. */
export async function myMasterClassRows(tx: Tx, actor: Actor): Promise<MyRow[]> {
  if (actor.role !== 'student' || !actor.personId) return []
  return (await tx.execute<MyRow>(sql`
    select mc.id, mc.title, mc.instructor, mc.about, mc.starts_at::text, mc.duration_min, mc.mode, mc.venue, mc.link, mc.seats, mc.is_open,
      exists (select 1 from master_class_seats s where s.master_class_id = mc.id and s.person_id = ${actor.personId}) as booked,
      mc.starts_at + make_interval(mins => mc.duration_min) < now() as over,
      now() between mc.starts_at - interval '15 minutes' and mc.starts_at + make_interval(mins => mc.duration_min) as live
    from master_classes mc
    where mc.deleted_at is null and mc.starts_at > now() - interval '1 day'
      and exists (select 1 from registrations r where r.person_id = ${actor.personId} and ${matchSql({ alias: 'mc' })})
    order by mc.starts_at`)).rows
}

/** Seats booked per class (a number only). Runs on the server's own connection: a student sees only their own seat. */
export async function seatsTaken(sys: Tx, classIds: string[]): Promise<Map<string, number>> {
  if (!classIds.length) return new Map()
  const rows = (await sys.execute<{ id: string; n: number }>(sql`
    select master_class_id as id, count(*)::int as n from master_class_seats where master_class_id = any(${ids(classIds)}) group by master_class_id`)).rows
  return new Map(rows.map((r) => [r.id, r.n]))
}

export function toMyMasterClasses(rows: MyRow[], taken: Map<string, number>): MyMasterClass[] {
  return rows.map((r) => ({
    id: r.id, title: r.title, instructor: r.instructor, about: r.about, startsAt: new Date(r.starts_at).toISOString(), durationMin: r.duration_min, mode: r.mode, venue: r.venue,
    link: r.booked && r.mode !== 'offline' ? r.link : null, booked: r.booked, open: r.is_open, over: r.over, live: r.live,
    seatsLeft: r.seats == null ? null : Math.max(0, r.seats - (taken.get(r.id) ?? 0)),
  }))
}

/** The student portal's list: the classes under the student's rule, the seats left counted on the server's connection. */
export async function myMasterClasses(actor: Actor): Promise<MyMasterClass[]> {
  const rows = await withTenant(actor, (tx) => myMasterClassRows(tx, actor))
  const limited = rows.filter((r) => r.seats != null).map((r) => r.id)
  const taken = limited.length ? await withSystem((sys) => seatsTaken(sys, limited)) : new Map<string, number>()
  return toMyMasterClasses(rows, taken)
}

/**
 * Step 1 of "I'm interested" / "Cancel my seat", under the student's own rule: the class must be one picked for them,
 * open and not started. Cancelling is done here; booking returns the registration the seat goes on.
 */
export async function checkBooking(tx: Tx, actor: Actor, rawId: string, book: boolean): Promise<string | null> {
  if (actor.role !== 'student' || !actor.personId || !actor.branchId) throw new Error('Only students book a master class')
  const id = uuid.parse(rawId)
  const [mc] = (await tx.execute<{ is_open: boolean; started: boolean; reg_id: string | null }>(sql`
    select mc.is_open, mc.starts_at < now() as started,
      (select r.id from registrations r where r.person_id = ${actor.personId} and ${matchSql({ alias: 'mc' })} order by r.created_at desc limit 1) as reg_id
    from master_classes mc where mc.id = ${id} and mc.deleted_at is null`)).rows
  if (!mc || !mc.reg_id) throw new Error('This master class is not for your course')
  if (!book) {
    if (mc.started) throw new Error('The class has started: the seat can no longer be cancelled')
    await tx.execute(sql`delete from master_class_seats where master_class_id = ${id} and person_id = ${actor.personId}`)
    return null
  }
  if (mc.started) throw new Error('Booking is over: the class has started')
  if (!mc.is_open) throw new Error('Booking for this master class is closed')
  return mc.reg_id
}

/** Step 2 of booking, on the server's own connection (it counts everyone's seats): the class is locked while the seat
 * limit is checked, so two last-second bookings never both get the last seat. */
export async function takeSeat(sys: Tx, actor: Actor, rawId: string, registrationId: string) {
  const id = uuid.parse(rawId)
  const [mc] = (await sys.execute<{ seats: number | null; taken: number; mine: boolean }>(sql`
    select seats, (select count(*)::int from master_class_seats where master_class_id = ${id}) as taken,
      exists (select 1 from master_class_seats where master_class_id = ${id} and person_id = ${actor.personId!}) as mine
    from master_classes where id = ${id} for update`)).rows
  if (!mc || mc.mine) return
  if (mc.seats != null && mc.taken >= mc.seats) throw new Error('Sorry, all seats are booked')
  await sys.execute(sql`insert into master_class_seats (master_class_id, branch_id, person_id, registration_id) values (${id}, ${actor.branchId!}, ${actor.personId!}, ${registrationId})
    on conflict (master_class_id, person_id) do nothing`)
}

/** The student presses "I'm interested" (book: true) or "Cancel my seat". */
export async function bookMasterClass(actor: Actor, rawId: string, book: boolean) {
  const reg = await withTenant(actor, (tx) => checkBooking(tx, actor, rawId, book))
  if (!reg) return { booked: false }
  await withSystem((sys) => takeSeat(sys, actor, rawId, reg))
  return { booked: true }
}
