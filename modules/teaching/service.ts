// Teaching: a course's syllabus, the topics each batch has covered (ticked by the trainer with the day's
// attendance), tests and their marks (with an answer-sheet photo), notes shared with students or other trainers, the
// trainer's class calendar, and the project / study help students ask of every trainer.
// Who may do what: the syllabus — head office, a branch manager or anyone who edits courses (academic manager);
// a batch's teaching — its trainer, or whoever manages the branch's batches.
import { archiveRow } from '@/modules/ops/archive'
import { createHash } from 'crypto'
import { sql } from 'drizzle-orm'
import { z } from 'zod'
import { audit } from '@/lib/audit'
import { can } from '@/lib/auth/permissions'
import { withSystem, type Actor, type Tx } from '@/lib/db/withTenant'
import { MAX_DOC_BYTES, sniffMime } from '@/modules/documents/service'
import { monthIST } from '@/lib/ist'
import { standsIn } from '@/modules/academics/class-days'
import { assertMarksBatch } from '@/modules/academics/service'
import { mailButton } from '@/lib/notify/layout'
import { fillTemplate, resolveTemplate } from '@/modules/templates/service'

const uuid = z.string().uuid()
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a date')
const isStudent = (a: Actor) => a.role === 'student'

/** Who sets a course's syllabus: whoever approves it (head office), adds courses (a branch manager) or edits them (the academic manager). */
export const canEditSyllabus = (a: Actor) => !isStudent(a) && (can(a, 'approve', 'teaching') || can(a, 'create', 'catalog') || can(a, 'update', 'catalog'))
/** Who teaches: a trainer (their batches), or whoever manages batches. */
export const canTeach = (a: Actor) => !isStudent(a) && can(a, 'create', 'teaching')

// ---- syllabus

export type Topic = { id: string; module: string | null; title: string; details: string | null; sort: number }
export type SyllabusChange = {
  id: string; by: string | null; branch: string | null; at: string; mine: boolean
  /** the whole proposed list (null: the topics are not changed) */
  topics: { id: string | null; module: string | null; title: string; details: string | null }[] | null
  file: { action: 'replace' | 'remove'; name: string | null } | null
}
export type Syllabus = { courseId: string; topics: Topic[]; file: { name: string; size: number; at: string } | null; pending: SyllabusChange | null; headOffice: boolean }

/** Whoever approves syllabus changes (head office by default); their own edits apply at once. */
export const approvesSyllabus = (a: Actor) => !isStudent(a) && can(a, 'approve', 'teaching')
/** Changes or deletes other trainers' notes and tests (everyone may their own). */
export const managesTeaching = (a: Actor) => !isStudent(a) && can(a, 'delete', 'teaching')

export async function courseSyllabus(tx: Tx, courseId: string, actor?: Actor): Promise<Syllabus> {
  const id = uuid.parse(courseId)
  const topics = (await tx.execute<{ id: string; module: string | null; title: string; details: string | null; sort_order: number }>(sql`
    select id, module, title, details, sort_order from course_topics where course_id = ${id} order by sort_order, created_at`)).rows
  const [f] = (await tx.execute<{ file_name: string; size_bytes: number; uploaded_at: string }>(sql`
    select file_name, size_bytes, uploaded_at from course_syllabus_files where course_id = ${id}`)).rows
  return {
    courseId: id, topics: topics.map((t) => ({ id: t.id, module: t.module, title: t.title, details: t.details, sort: t.sort_order })),
    file: f ? { name: f.file_name, size: f.size_bytes, at: new Date(f.uploaded_at).toISOString() } : null,
    pending: actor && !isStudent(actor) ? await pendingChange(id, actor) : null, headOffice: !!actor && approvesSyllabus(actor),
  }
}

/** The change waiting for a course, with who proposed it and from where (names across branches: the server's own connection). */
async function pendingChange(courseId: string, actor: Actor): Promise<SyllabusChange | null> {
  const [c] = await withSystem(async (sys) => (await sys.execute<{ id: string; topics: SyllabusChange['topics']; file_action: 'replace' | 'remove' | null; file_name: string | null; proposed_by: string | null; by: string | null; branch: string | null; updated_at: string }>(sql`
    select s.id, s.topics, s.file_action, s.file_name, s.proposed_by, u.name as by, b.name as branch, s.updated_at
    from syllabus_changes s left join users u on u.id = s.proposed_by left join branches b on b.id = s.branch_id
    where s.course_id = ${courseId} and s.status = 'pending'`)).rows)
  return c ? { id: c.id, by: c.by, branch: c.branch, at: new Date(c.updated_at).toISOString(), mine: c.proposed_by === actor.userId, topics: c.topics, file: c.file_action ? { action: c.file_action, name: c.file_name } : null } : null
}

const topicInput = z.object({
  id: uuid.optional().nullable(),
  module: z.preprocess((v) => (v == null ? null : String(v).trim() || null), z.string().max(120).nullable()),
  title: z.string().trim().min(2, 'Every topic needs a title').max(200),
  details: z.preprocess((v) => (v == null ? null : String(v).trim() || null), z.string().max(1000).nullable()),
})
export type TopicInput = { id?: string | null; module?: string | null; title: string; details?: string | null }

/** Puts a topic list live, in this order. Topics kept keep their id (so batches' ticks stay); removed ones go. */
async function applyTopics(tx: Tx, actor: Actor, courseId: string, list: z.infer<typeof topicInput>[]) {
  const live = (await tx.execute<{ id: string }>(sql`select id from course_topics where course_id = ${courseId}`)).rows.map((r) => r.id)
  const keep = list.map((t) => t.id).filter((x): x is string => !!x && live.includes(x))
  await tx.execute(sql`delete from course_topics where course_id = ${courseId} ${keep.length ? sql`and id not in (${sql.join(keep.map((k) => sql`${k}::uuid`), sql`, `)})` : sql``}`)
  for (const [i, t] of list.entries()) {
    // a topic removed meanwhile (another change approved) comes back as a new one
    if (t.id && keep.includes(t.id)) await tx.execute(sql`update course_topics set module = ${t.module}, title = ${t.title}, details = ${t.details}, sort_order = ${i} where id = ${t.id} and course_id = ${courseId}`)
    else await tx.execute(sql`insert into course_topics (course_id, module, title, details, sort_order, created_by) values (${courseId}, ${t.module}, ${t.title}, ${t.details}, ${i}, ${actor.userId})`)
  }
}

/** The change waiting for this course, to add to: the author's own; someone else's blocks a second one. */
async function myPending(tx: Tx, actor: Actor, courseId: string) {
  // read, not locked: only its author may change a pending change (the one-pending-per-course index guards a race)
  const [c] = (await tx.execute<{ id: string; proposed_by: string | null }>(sql`select id, proposed_by from syllabus_changes where course_id = ${courseId} and status = 'pending'`)).rows
  if (c && c.proposed_by !== actor.userId) throw new Error('Another change to this syllabus is waiting for head office. It must be approved or turned down first.')
  return c?.id ?? null
}

/**
 * Saves the whole topic list. Head office: live at once, for every branch. Anyone else who may edit the syllabus:
 * a change waiting for head office's approval (their own waiting change is updated).
 */
export async function saveSyllabus(tx: Tx, actor: Actor, courseId: string, raw: TopicInput[]) {
  if (!canEditSyllabus(actor)) throw new Error('Only head office, a branch manager or the academic manager sets the syllabus')
  const id = uuid.parse(courseId)
  const list = z.array(topicInput).max(300, 'At most 300 topics').parse(raw)
  const [c] = (await tx.execute<{ id: string }>(sql`select id from courses where id = ${id}`)).rows
  if (!c) throw new Error('Course not found')
  if (approvesSyllabus(actor)) {
    await applyTopics(tx, actor, id, list)
    await audit(tx, actor, { action: 'set_syllabus', entity: 'course', entityId: id, after: { topics: list.length } })
    return { pending: false, topics: list.length }
  }
  const mine = await myPending(tx, actor, id)
  if (mine) await tx.execute(sql`update syllabus_changes set topics = ${JSON.stringify(list)}::jsonb, updated_at = now() where id = ${mine}`)
  else await tx.execute(sql`insert into syllabus_changes (course_id, branch_id, topics, proposed_by) values (${id}, ${actor.branchId ?? null}, ${JSON.stringify(list)}::jsonb, ${actor.userId})`)
  await audit(tx, actor, { action: 'propose_syllabus', entity: 'course', entityId: id, after: { topics: list.length } })
  return { pending: true, topics: list.length }
}

function checkFile(file: { fileName: string; bytes: Buffer }) {
  if (!file.bytes.length) throw new Error('The file is empty')
  if (file.bytes.length > 10 * 1024 * 1024) throw new Error('The syllabus file must be 10 MB or smaller')
  const mime = sniffMime(file.bytes)
  if (!mime) throw new Error('Upload the syllabus as a PDF or a picture')
  return { mime, name: (file.fileName.trim() || 'syllabus').slice(0, 200).replace(/[\/\r\n"]/g, '_') }
}
async function applyFile(tx: Tx, actor: Actor, courseId: string, file: { name: string; mime: string; bytes: Buffer } | null) {
  if (!file) { await tx.execute(sql`delete from course_syllabus_files where course_id = ${courseId}`); return }
  await tx.execute(sql`
    insert into course_syllabus_files (course_id, file_name, mime, size_bytes, data, uploaded_by) values (${courseId}, ${file.name}, ${file.mime}, ${file.bytes.length}, ${file.bytes}, ${actor.userId})
    on conflict (course_id) do update set file_name = excluded.file_name, mime = excluded.mime, size_bytes = excluded.size_bytes, data = excluded.data, uploaded_by = excluded.uploaded_by, uploaded_at = now()`)
}

/** The syllabus file (or its removal, with null): live at once for head office, otherwise part of the waiting change. */
export async function setSyllabusFile(tx: Tx, actor: Actor, courseId: string, file: { fileName: string; bytes: Buffer } | null) {
  if (!canEditSyllabus(actor)) throw new Error('Only head office, a branch manager or the academic manager sets the syllabus')
  const id = uuid.parse(courseId)
  const f = file ? checkFile(file) : null
  if (approvesSyllabus(actor)) {
    await applyFile(tx, actor, id, f && file ? { ...f, bytes: file.bytes } : null)
    await audit(tx, actor, { action: 'syllabus_file', entity: 'course', entityId: id, after: { name: f?.name ?? null } })
    return { pending: false }
  }
  const mine = await myPending(tx, actor, id)
  const fa = f && file ? 'replace' : 'remove', fn = f?.name ?? null, fm = f?.mime ?? null, fs = file?.bytes.length ?? null, fd = f && file ? file.bytes : null
  if (mine) await tx.execute(sql`update syllabus_changes set file_action = ${fa}, file_name = ${fn}, mime = ${fm}, size_bytes = ${fs}, data = ${fd}, updated_at = now() where id = ${mine}`)
  else await tx.execute(sql`insert into syllabus_changes (course_id, branch_id, file_action, file_name, mime, size_bytes, data, proposed_by) values (${id}, ${actor.branchId ?? null}, ${fa}, ${fn}, ${fm}, ${fs}, ${fd}, ${actor.userId})`)
  await audit(tx, actor, { action: 'propose_syllabus_file', entity: 'course', entityId: id, after: { name: fn } })
  return { pending: true }
}

export type SyllabusChangeRow = { id: string; courseId: string; course: string; by: string | null; branch: string | null; at: string; topics: number | null; file: 'replace' | 'remove' | null }

/** Head office: the syllabus changes waiting for approval, from every branch. */
export async function listSyllabusChanges(tx: Tx, actor: Actor): Promise<SyllabusChangeRow[]> {
  if (!approvesSyllabus(actor)) return []
  const rows = (await tx.execute<{ id: string; course_id: string; course: string; by: string | null; branch: string | null; updated_at: string; n: number | null; file_action: 'replace' | 'remove' | null }>(sql`
    select s.id, s.course_id, c.title as course, u.name as by, b.name as branch, s.updated_at, jsonb_array_length(s.topics) as n, s.file_action
    from syllabus_changes s join courses c on c.id = s.course_id left join users u on u.id = s.proposed_by left join branches b on b.id = s.branch_id
    where s.status = 'pending' order by s.updated_at`)).rows
  return rows.map((r) => ({ id: r.id, courseId: r.course_id, course: r.course, by: r.by, branch: r.branch, at: new Date(r.updated_at).toISOString(), topics: r.n, file: r.file_action }))
}

/** Head office approves (the change goes live for every branch) or turns it down with a reason; the author may withdraw it. */
export async function decideSyllabusChange(tx: Tx, actor: Actor, changeId: string, approve: boolean, note: string | null) {
  const [c] = (await tx.execute<{ id: string; course_id: string; status: string; proposed_by: string | null; topics: unknown; file_action: string | null; file_name: string | null; mime: string | null; data: Buffer | null }>(sql`
    select id, course_id, status, proposed_by, topics, file_action, file_name, mime, data from syllabus_changes where id = ${uuid.parse(changeId)}`)).rows
  if (!c) throw new Error('Change not found')
  // locked only once allowed: only head office (or the author withdrawing) may change it, and a lock needs that right
  if (approvesSyllabus(actor) || (!approve && c.proposed_by === actor.userId)) await tx.execute(sql`select 1 from syllabus_changes where id = ${c.id} for update`)
  if (c.status !== 'pending') throw new Error(`This change is already ${c.status}`)
  const withdraw = !approve && !approvesSyllabus(actor) && c.proposed_by === actor.userId
  if (!approvesSyllabus(actor) && !withdraw) throw new Error('Only head office approves syllabus changes')
  const why = note?.trim().slice(0, 500) || null
  if (!approve && !withdraw && !why) throw new Error('Say why the change is turned down')
  if (approve) {
    if (c.topics) await applyTopics(tx, actor, c.course_id, z.array(topicInput).parse(c.topics))
    if (c.file_action === 'remove') await applyFile(tx, actor, c.course_id, null)
    if (c.file_action === 'replace' && c.data) await applyFile(tx, actor, c.course_id, { name: c.file_name ?? 'syllabus', mime: c.mime ?? 'application/pdf', bytes: c.data })
  }
  const status = approve ? 'approved' : withdraw ? 'withdrawn' : 'rejected'
  await tx.execute(sql`update syllabus_changes set status = ${status}, decided_by = ${actor.userId}, decided_at = now(), decision_note = ${why} where id = ${c.id}`)
  await audit(tx, actor, { action: `syllabus_${status}`, entity: 'course', entityId: c.course_id, after: { changeId: c.id, note: why } })
  return { status }
}

export async function syllabusFile(tx: Tx, courseId: string) {
  if (!uuid.safeParse(courseId).success) return null
  const [f] = (await tx.execute<{ file_name: string; mime: string; data: Buffer }>(sql`select file_name, mime, data from course_syllabus_files where course_id = ${courseId}`)).rows
  return f ?? null
}

// ---- a batch's teaching

type BatchRef = { id: string; branch_id: string; course_id: string | null; trainer_id: string | null; name: string }
/** The batch, if this person teaches it: every batch, their own, or (on that day, else today) one they stand in for. */
async function teachBatch(tx: Tx, actor: Actor, batchId: string, day?: string): Promise<BatchRef> {
  if (!canTeach(actor)) throw new Error('Forbidden: teaching')
  const [b] = (await tx.execute<BatchRef>(sql`select id, branch_id, course_id, trainer_id, name from batches where id = ${uuid.parse(batchId)}`)).rows
  if (!b) throw new Error('Batch not found')
  if (!can(actor, 'all', 'batch') && b.trainer_id !== actor.userId && !(await standsIn(tx, actor.userId, b.id, day)))
    throw new Error(day ? 'Forbidden: this is not your batch on that day' : 'Forbidden: this is not your batch')
  return b
}

/** teachBatch, for a change to attendance or the syllabus: only the batch's trainer (or stand-in, or attendance:all). */
async function markBatch(tx: Tx, actor: Actor, batchId: string, day?: string): Promise<BatchRef> {
  const b = await teachBatch(tx, actor, batchId, day)
  await assertMarksBatch(tx, actor, { id: b.id, trainerId: b.trainer_id }, day)
  return b
}

// A batch has no syllabus of its own: each student follows the syllabus of THEIR course (a CAD trainer teaching a web
// student ticks the web topics), and every tick the trainer makes is kept on the student (student_topic_marks), with
// the day, the batch and the trainer. Moved to another batch or trainer, the student takes all of it along: what an
// earlier trainer ticked stays ticked (no later trainer unticks it) and what is complete stays locked.
// Any topic of any module can be ticked, in any order, by the trainer and by the student: nothing is held back.

/** One topic of the courses of the batch's students. coveredOn: the latest day, once every student on that course has it. */
export type BatchTopic = Topic & {
  coveredOn: string | null
  /** the course it belongs to (a batch can hold students of several courses) */
  course: string | null
  /** days this batch ticked it (for the day's class) */
  days: string[]
  /** students on that course who have it ticked (by any trainer) / who confirmed it / how many are on that course */
  taught: number; confirmed: number; members: number
  /** ticked and confirmed for every student on that course */
  locked: boolean
}
export type TestFileRow = { id: string; name: string; size: number }
export type TestRow = { id: string; title: string; date: string; maxScore: number; marks: { registrationId: string; score: number | null; sheetDocId: string | null }[]; files: TestFileRow[] }
export type NoteRow = { id: string; title: string; body: string | null; url: string | null; fileName: string | null; size: number | null; batch: string | null; batchId: string | null; shareStudents: boolean; shareTrainers: boolean; by: string | null; mine: boolean; at: string }

type Member = { id: string; branch_id: string; course_id: string | null }
async function membersOf(tx: Tx, batchId: string, only?: string[] | null): Promise<Member[]> {
  return (await tx.execute<Member>(sql`
    select r.id, r.branch_id, r.course_id from batch_members m join registrations r on r.id = m.registration_id
    where m.batch_id = ${batchId} ${only ? sql`and r.id in (${only.length ? sql.join(only.map((i) => sql`${i}::uuid`), sql`, `) : sql`null`})` : sql``}`)).rows
}
const idList = (ids: string[]) => sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)

/**
 * The trainer ticks topics (on a day) or unticks them (on null) for students of the batch: all of them (who: null) or
 * some. Each student gets only the topics of their own course. A tick already made by another batch / trainer, or one
 * the student confirmed, is left as it is; an untick takes off only this batch's own ticks the student has not confirmed.
 */
async function tickStudents(tx: Tx, actor: Actor, b: BatchRef, who: string[] | null, topicIds: string[], on: string | null) {
  const ids = [...new Set(topicIds)]
  if (!ids.length) return 0
  const studs = await membersOf(tx, b.id, who)
  if (!studs.length) return 0
  const regs = idList(studs.map((s) => s.id)), list = idList(ids)
  if (!on) {
    const gone = await tx.execute(sql`
      delete from student_topic_marks s where s.batch_id = ${b.id} and s.registration_id in (${regs}) and s.topic_id in (${list})
        and not exists (select 1 from student_topics st where st.registration_id = s.registration_id and st.topic_id = s.topic_id) returning s.registration_id`)
    return gone.rows.length
  }
  const done = await tx.execute(sql`
    insert into student_topic_marks (registration_id, topic_id, branch_id, batch_id, covered_on, marked_by)
    select r.id, t.id, r.branch_id, ${b.id}, ${on}, ${actor.userId}
    from registrations r join course_topics t on t.course_id = r.course_id
    where r.id in (${regs}) and t.id in (${list})
    on conflict (registration_id, topic_id) do update set covered_on = excluded.covered_on, marked_by = excluded.marked_by
      where student_topic_marks.batch_id is not distinct from excluded.batch_id
        and not exists (select 1 from student_topics st where st.registration_id = student_topic_marks.registration_id and st.topic_id = student_topic_marks.topic_id)
    returning registration_id`)
  return done.rows.length
}

/** The syllabus of the batch's students (their own courses), what is covered (and when), its tests with every student's marks. */
export async function batchTeaching(tx: Tx, actor: Actor, batchId: string, day?: string | null) {
  const b = await teachBatch(tx, actor, batchId, day ? isoDate.parse(day) : undefined)
  const studs = await membersOf(tx, b.id)
  const courseIds = [...new Set(studs.map((s) => s.course_id).filter(Boolean))] as string[]
  const rows = courseIds.length ? (await tx.execute<{ id: string; course_id: string; course: string; module: string | null; title: string; details: string | null; sort_order: number }>(sql`
    select t.id, t.course_id, c.title as course, t.module, t.title, t.details, t.sort_order from course_topics t join courses c on c.id = t.course_id
    where t.course_id in (${idList(courseIds)}) order by c.title, t.sort_order, t.created_at`)).rows : []
  const regs = studs.length ? idList(studs.map((s) => s.id)) : null
  const marks = regs ? (await tx.execute<{ registration_id: string; topic_id: string; covered_on: string; batch_id: string | null }>(sql`
    select registration_id, topic_id, covered_on::text, batch_id from student_topic_marks where registration_id in (${regs})`)).rows : []
  const conf = new Set(regs ? (await tx.execute<{ k: string }>(sql`select registration_id || ':' || topic_id as k from student_topics where registration_id in (${regs})`)).rows.map((r) => r.k) : [])
  const many = courseIds.length > 1
  const topics: BatchTopic[] = rows.map((t) => {
    const on = studs.filter((s) => s.course_id === t.course_id)
    const m = marks.filter((x) => x.topic_id === t.id && on.some((s) => s.id === x.registration_id))
    const confirmed = on.filter((s) => conf.has(`${s.id}:${t.id}`)).length
    const all = on.length > 0 && m.length >= on.length
    return {
      id: t.id, module: many ? [t.course, t.module].filter(Boolean).join(' · ') : t.module, title: t.title, details: t.details, sort: t.sort_order, course: t.course,
      coveredOn: all ? m.map((x) => x.covered_on).sort().at(-1)! : null,
      days: [...new Set(m.filter((x) => x.batch_id === b.id).map((x) => x.covered_on))],
      taught: m.length, confirmed, members: on.length,
      locked: all && on.every((s) => conf.has(`${s.id}:${t.id}`) && m.some((x) => x.registration_id === s.id)),
    }
  })
  const tests = (await tx.execute<{ id: string; title: string; test_date: string; max_score: number }>(sql`select id, title, test_date::text, max_score from tests where batch_id = ${b.id} order by test_date desc, created_at desc`)).rows
  const tmarks = tests.length ? (await tx.execute<{ test_id: string; registration_id: string; score: number | null; sheet_doc_id: string | null }>(sql`
    select test_id, registration_id, score, sheet_doc_id from assessments where test_id in (${idList(tests.map((t) => t.id))})`)).rows : []
  const one = courseIds.length === 1 ? courseIds[0] : null
  const file = one ? (await tx.execute<{ file_name: string }>(sql`select file_name from course_syllabus_files where course_id = ${one}`)).rows[0] : null
  const tfiles = tests.length ? (await tx.execute<{ id: string; test_id: string; file_name: string; size_bytes: number }>(sql`
    select id, test_id, file_name, size_bytes from test_files where test_id in (${idList(tests.map((t) => t.id))}) order by uploaded_at`)).rows : []
  return {
    courseId: one, syllabusFile: file?.file_name ?? null,
    topics,
    tests: tests.map((t) => ({ id: t.id, title: t.title, date: t.test_date, maxScore: t.max_score, marks: tmarks.filter((m) => m.test_id === t.id).map((m) => ({ registrationId: m.registration_id, score: m.score, sheetDocId: m.sheet_doc_id })),
      files: tfiles.filter((f) => f.test_id === t.id).map((f) => ({ id: f.id, name: f.file_name, size: f.size_bytes })) })) as TestRow[],
  }
}

/**
 * The day's class: its session (made if needed), the topics taught ticked off each student's own syllabus, and the
 * topic line. forStudents: the topics were taught only to these students (not the whole batch).
 */
export async function setDayTopics(tx: Tx, actor: Actor, batchId: string, date: string, topicIds: string[], extra?: string | null, forStudents?: string[] | null) {
  const d = isoDate.parse(date)
  const b = await markBatch(tx, actor, batchId, d)
  const ids = [...new Set(z.array(uuid).max(50).parse(topicIds))]
  const titles = ids.length ? (await tx.execute<{ id: string; title: string }>(sql`
    select id, title from course_topics where id in (${idList(ids)})
      and course_id in (select r.course_id from batch_members m join registrations r on r.id = m.registration_id where m.batch_id = ${b.id})`)).rows : []
  if (titles.length !== ids.length) throw new Error('A topic is not in the syllabus of this batch’s students')
  const line = [...titles.map((t) => t.title), extra?.trim()].filter(Boolean).join(' · ').slice(0, 500) || null
  const [s] = (await tx.execute<{ id: string }>(sql`
    insert into class_sessions (batch_id, branch_id, session_date, topic, created_by) values (${b.id}, ${b.branch_id}, ${d}, ${line}, ${actor.userId})
    on conflict (batch_id, session_date) do update set topic = excluded.topic returning id`)).rows
  const who = forStudents ? z.array(uuid).max(500).parse(forStudents) : null
  if (who && ids.length && !who.length) throw new Error('Pick the students this topic was taught to')
  // what this batch ticked for this day before and is no longer ticked is unticked (unless the student confirmed it)
  const studs = await membersOf(tx, b.id, who)
  if (studs.length) await tx.execute(sql`
    delete from student_topic_marks s where s.batch_id = ${b.id} and s.covered_on = ${d} and s.registration_id in (${idList(studs.map((x) => x.id))})
      ${ids.length ? sql`and s.topic_id not in (${idList(ids)})` : sql``}
      and not exists (select 1 from student_topics st where st.registration_id = s.registration_id and st.topic_id = s.topic_id)`)
  await tickStudents(tx, actor, b, who, ids, d)
  return s.id
}

/** Topics ticked and confirmed for every student of the batch on that course: complete, so locked. */
async function lockedTopics(tx: Tx, batchId: string, topicId?: string) {
  return (await tx.execute<{ topic_id: string }>(sql`
    select t.id as topic_id from batch_members m join registrations r on r.id = m.registration_id join course_topics t on t.course_id = r.course_id
    where m.batch_id = ${batchId} ${topicId ? sql`and t.id = ${topicId}` : sql``}
    group by t.id
    having bool_and(exists (select 1 from student_topic_marks s where s.registration_id = r.id and s.topic_id = t.id)
      and exists (select 1 from student_topics st where st.registration_id = r.id and st.topic_id = t.id))`)).rows.map((r) => r.topic_id)
}

/** Ticks one topic on or off for every student of the batch on that course, without a class (catching up the record). */
export async function setTopicCovered(tx: Tx, actor: Actor, batchId: string, topicId: string, coveredOn: string | null) {
  const b = await markBatch(tx, actor, batchId)
  const id = uuid.parse(topicId)
  if ((await lockedTopics(tx, b.id, id)).length) throw new Error('Locked: you and your students both marked this topic complete')
  await tickStudents(tx, actor, b, null, [id], coveredOn ? isoDate.parse(coveredOn) : null)
}

// ---- syllabus per student: in one batch every student can be at a different topic (or on a different course)

export type StudentTopic = Topic & {
  /** a trainer ticked it for this student, on this day (in this batch or an earlier one) */
  coveredOn: string | null
  /** 'student': ticked in this batch (can be unticked here); 'earlier': ticked in another batch / by an earlier trainer (kept) */
  by: 'earlier' | 'student' | null
  /** who ticked it, when another trainer did */
  byName: string | null
  /** the student ticked it too in their portal */
  confirmed: boolean
  /** ticked by both: complete, cannot be unticked */
  locked: boolean
}
export type StudentSyllabus = { registrationId: string; name: string; regNo: string; course: string | null; topics: StudentTopic[]; done: number; complete: number }

/** Each student of the batch with the syllabus of their own course: what any trainer ticked for them and what they confirmed. */
export async function batchStudentSyllabus(tx: Tx, actor: Actor, batchId: string): Promise<StudentSyllabus[]> {
  const b = await teachBatch(tx, actor, batchId)
  const studs = (await tx.execute<{ id: string; name: string; reg_no: string; course_id: string | null; course: string | null }>(sql`
    select r.id, trim(p.first_name || ' ' || coalesce(p.last_name, '')) as name, r.reg_no, r.course_id, c.title as course
    from batch_members m join registrations r on r.id = m.registration_id join persons p on p.id = r.person_id left join courses c on c.id = r.course_id
    where m.batch_id = ${b.id} order by name`)).rows
  if (!studs.length) return []
  const courseIds = [...new Set(studs.map((x) => x.course_id).filter(Boolean))] as string[]
  const topics = courseIds.length ? (await tx.execute<{ id: string; course_id: string; module: string | null; title: string; details: string | null; sort_order: number }>(sql`
    select id, course_id, module, title, details, sort_order from course_topics where course_id in (${idList(courseIds)}) order by sort_order, created_at`)).rows : []
  const ids = idList(studs.map((x) => x.id))
  const own = (await tx.execute<{ registration_id: string; topic_id: string; covered_on: string; batch_id: string | null; marked_by: string | null }>(sql`
    select registration_id, topic_id, covered_on::text, batch_id, marked_by from student_topic_marks where registration_id in (${ids})`)).rows
  // the names of earlier trainers (they may be of another branch: names only)
  const others = [...new Set(own.filter((x) => x.batch_id !== b.id && x.marked_by).map((x) => x.marked_by!))]
  const names = new Map(others.length ? (await withSystem((sys) => sys.execute<{ id: string; name: string }>(sql`select id, name from users where id in (${idList(others)})`))).rows.map((u) => [u.id, u.name] as const) : [])
  const conf = new Set((await tx.execute<{ k: string }>(sql`select registration_id || ':' || topic_id as k from student_topics where registration_id in (${ids})`)).rows.map((r) => r.k))
  return studs.map((st) => {
    const list: StudentTopic[] = topics.filter((t) => t.course_id === st.course_id).map((t) => {
      const mine = own.find((x) => x.registration_id === st.id && x.topic_id === t.id)
      const coveredOn = mine?.covered_on ?? null
      const confirmed = conf.has(`${st.id}:${t.id}`)
      const earlier = !!mine && mine.batch_id !== b.id
      return { id: t.id, module: t.module, title: t.title, details: t.details, sort: t.sort_order, coveredOn, by: mine ? (earlier ? 'earlier' : 'student') : null,
        byName: earlier && mine.marked_by ? names.get(mine.marked_by) ?? null : null, confirmed, locked: !!coveredOn && confirmed }
    })
    return { registrationId: st.id, name: st.name, regNo: st.reg_no, course: st.course, topics: list, done: list.filter((x) => x.coveredOn).length, complete: list.filter((x) => x.locked).length }
  })
}

/** The trainer ticks topics (on a day) or unticks them (coveredOn null) for one student of the batch. Complete topics stay. */
export async function setStudentTopics(tx: Tx, actor: Actor, batchId: string, registrationId: string, topicIds: string[], coveredOn: string | null, skipOtherCourse = false) {
  const b = await markBatch(tx, actor, batchId)
  const rid = uuid.parse(registrationId)
  let ids = [...new Set(z.array(uuid).max(300).parse(topicIds))]
  if (!ids.length) return 0
  const [r] = await membersOf(tx, b.id, [rid])
  if (!r) throw new Error('This student is not in this batch')
  if (!r.course_id) throw new Error('This student has no course with a syllabus: set their course on the registration')
  const ok = (await tx.execute<{ id: string }>(sql`select id from course_topics where course_id = ${r.course_id} and id in (${idList(ids)})`)).rows
  if (ok.length !== ids.length) {
    // the day's class: a student on another course simply does not get those topics
    if (!skipOtherCourse) throw new Error('A topic is not in this student’s course syllabus')
    ids = ok.map((x) => x.id)
    if (!ids.length) return 0
  }
  const list = idList(ids)
  if (!coveredOn) {
    const locked = (await tx.execute(sql`select 1 from student_topic_marks s join student_topics st on st.registration_id = s.registration_id and st.topic_id = s.topic_id
      where s.registration_id = ${rid} and s.topic_id in (${list}) limit 1`)).rows
    if (locked.length) throw new Error('Locked: the trainer and the student both marked this topic complete')
    const earlier = (await tx.execute(sql`select 1 from student_topic_marks where registration_id = ${rid} and topic_id in (${list}) and batch_id is distinct from ${b.id} limit 1`)).rows
    if (earlier.length && !skipOtherCourse) throw new Error('Ticked by an earlier trainer (another batch): it stays as it is')
    await tickStudents(tx, actor, b, [rid], ids, null)
    await audit(tx, actor, { action: 'untick_student_topics', entity: 'registration', entityId: rid, before: { topicIds: ids, batchId: b.id } })
    return ids.length
  }
  const d = isoDate.parse(coveredOn)
  await tickStudents(tx, actor, b, [rid], ids, d)
  await audit(tx, actor, { action: 'tick_student_topics', entity: 'registration', entityId: rid, after: { topicIds: ids, coveredOn: d, batchId: b.id } })
  return ids.length
}

const testInput = z.object({ title: z.string().trim().min(2, 'Give the test a title').max(150), date: isoDate, maxScore: z.number().int().min(1, 'Total marks must be at least 1').max(1000) })
export type TestInput = z.input<typeof testInput>

export async function createTest(tx: Tx, actor: Actor, batchId: string, raw: TestInput) {
  if (!can(actor, 'create', 'assessment')) throw new Error('Forbidden: grades')
  const b = await teachBatch(tx, actor, batchId)
  const v = testInput.parse(raw)
  const [t] = (await tx.execute<{ id: string }>(sql`insert into tests (branch_id, batch_id, title, test_date, max_score, created_by) values (${b.branch_id}, ${b.id}, ${v.title}, ${v.date}, ${v.maxScore}, ${actor.userId}) returning id`)).rows
  await audit(tx, actor, { action: 'create_test', entity: 'batch', entityId: b.id, after: v })
  return t
}

async function testOf(tx: Tx, actor: Actor, testId: string) {
  if (!can(actor, 'create', 'assessment')) throw new Error('Forbidden: grades')
  const [t] = (await tx.execute<{ id: string; batch_id: string; title: string; max_score: number; branch_id: string }>(sql`select id, batch_id, title, max_score, branch_id from tests where id = ${uuid.parse(testId)}`)).rows
  if (!t) throw new Error('Test not found')
  await teachBatch(tx, actor, t.batch_id)
  return t
}

/** A file of a test (question paper, answer key…): the test's trainer adds as many as needed (PDF or picture, 10 MB each). */
export async function addTestFile(tx: Tx, actor: Actor, testId: string, file: { fileName: string; bytes: Buffer }) {
  const t = await testOf(tx, actor, testId)
  if (!file.bytes.length) throw new Error('The file is empty')
  if (file.bytes.length > 10 * 1024 * 1024) throw new Error('Files must be 10 MB or smaller')
  const mime = sniffMime(file.bytes)
  if (!mime) throw new Error('Upload a PDF or a picture (JPG, PNG, WebP)')
  const [{ n }] = (await tx.execute<{ n: number }>(sql`select count(*)::int as n from test_files where test_id = ${t.id}`)).rows
  if (n >= 20) throw new Error('A test can have up to 20 files')
  const name = (file.fileName.trim() || 'test').slice(0, 200).replace(/[\/\r\n"]/g, '_')
  const [f] = (await tx.execute<{ id: string }>(sql`
    insert into test_files (test_id, branch_id, file_name, mime, size_bytes, data, uploaded_by) values (${t.id}, ${t.branch_id}, ${name}, ${mime}, ${file.bytes.length}, ${file.bytes}, ${actor.userId}) returning id`)).rows
  await audit(tx, actor, { action: 'add_test_file', entity: 'test', entityId: t.id, after: { file: name } })
  return f
}

/** Takes a file off a test. */
export async function deleteTestFile(tx: Tx, actor: Actor, fileId: string) {
  const [f] = (await tx.execute<{ test_id: string; file_name: string }>(sql`select test_id, file_name from test_files where id = ${uuid.parse(fileId)}`)).rows
  if (!f) throw new Error('File not found')
  const t = await testOf(tx, actor, f.test_id)
  await tx.execute(sql`delete from test_files where id = ${fileId}`)
  await audit(tx, actor, { action: 'delete_test_file', entity: 'test', entityId: t.id, before: { file: f.file_name } })
}

/** A test's file, to download (the database shows it only to the test's branch, its trainer, and its batch's students). */
export async function testFile(tx: Tx, id: string) {
  if (!uuid.safeParse(id).success) return null
  const [f] = (await tx.execute<{ file_name: string; mime: string; data: Buffer }>(sql`select file_name, mime, data from test_files where id = ${id}`)).rows
  return f ?? null
}

/** Marks obtained per student (empty = not marked yet). Each is the student's grade for this test. */
export async function saveTestMarks(tx: Tx, actor: Actor, testId: string, rows: { registrationId: string; score: number | null }[]) {
  const t = await testOf(tx, actor, testId)
  const members = new Set((await tx.execute<{ registration_id: string }>(sql`select registration_id from batch_members where batch_id = ${t.batch_id}`)).rows.map((r) => r.registration_id))
  for (const r of rows) {
    if (!members.has(r.registrationId)) throw new Error('Marks can only be given to students of this batch')
    if (r.score == null) {
      // marks cleared: the row goes, unless it holds an answer sheet (that stays, without a score)
      await tx.execute(sql`delete from assessments where test_id = ${t.id} and registration_id = ${r.registrationId} and sheet_doc_id is null`)
      await tx.execute(sql`update assessments set score = null where test_id = ${t.id} and registration_id = ${r.registrationId}`)
      continue
    }
    if (!Number.isInteger(r.score) || r.score < 0 || r.score > t.max_score) throw new Error(`Marks must be between 0 and ${t.max_score}`)
    await tx.execute(sql`
      insert into assessments (branch_id, registration_id, kind, title, score, max_score, test_id, created_by) values (${t.branch_id}, ${r.registrationId}, 'test', ${t.title}, ${r.score}, ${t.max_score}, ${t.id}, ${actor.userId})
      on conflict (test_id, registration_id) where test_id is not null do update set score = excluded.score, max_score = excluded.max_score, title = excluded.title`)
  }
  await audit(tx, actor, { action: 'test_marks', entity: 'test', entityId: t.id, after: { count: rows.length } })
}

/** A photo or PDF of the student's answer sheet, kept with their documents and linked to the test's grade. */
export async function uploadAnswerSheet(tx: Tx, actor: Actor, testId: string, registrationId: string, file: { fileName: string; bytes: Buffer }) {
  const t = await testOf(tx, actor, testId)
  const [m] = (await tx.execute(sql`select 1 from batch_members where batch_id = ${t.batch_id} and registration_id = ${uuid.parse(registrationId)}`)).rows
  if (!m) throw new Error('This student is not in the batch')
  if (!file.bytes.length) throw new Error('The file is empty')
  if (file.bytes.length > MAX_DOC_BYTES) throw new Error('Files must be 5 MB or smaller')
  const mime = sniffMime(file.bytes)
  if (!mime) throw new Error('Upload a picture (JPG, PNG, WebP) or a PDF')
  const [reg] = (await tx.execute<{ branch_id: string }>(sql`select branch_id from registrations where id = ${registrationId}`)).rows
  const [doc] = (await tx.execute<{ id: string }>(sql`
    insert into registration_documents (branch_id, registration_id, kind, file_name, mime, size_bytes, sha256, data, uploaded_by)
    values (${reg.branch_id}, ${registrationId}, 'answer_sheet', ${(file.fileName.trim() || 'answer-sheet').slice(0, 200).replace(/[\/\r\n"]/g, '_')}, ${mime}, ${file.bytes.length}, ${createHash('sha256').update(file.bytes).digest('hex')}, ${file.bytes}, ${actor.userId}) returning id`)).rows
  await tx.execute(sql`
    insert into assessments (branch_id, registration_id, kind, title, score, max_score, test_id, sheet_doc_id, created_by) values (${t.branch_id}, ${registrationId}, 'test', ${t.title}, null, ${t.max_score}, ${t.id}, ${doc.id}, ${actor.userId})
    on conflict (test_id, registration_id) where test_id is not null do update set sheet_doc_id = excluded.sheet_doc_id`)
  return doc.id
}

export async function deleteTest(tx: Tx, actor: Actor, testId: string) {
  if (!can(actor, 'delete', 'assessment')) throw new Error('Forbidden: delete tests')
  const t = await testOf(tx, actor, testId)
  const [own] = (await tx.execute<{ created_by: string | null }>(sql`select created_by from tests where id = ${t.id}`)).rows
  if (own?.created_by && own.created_by !== actor.userId && !managesTeaching(actor)) throw new Error('Another trainer made this test: deleting it needs “Manage others’ notes & tests”')
  await archiveRow(tx, actor, { kind: 'test', table: 'tests', id: t.id, title: `Test: ${t.title}`, children: [{ table: 'assessments', col: 'test_id' }] })
  await tx.execute(sql`delete from tests where id = ${t.id}`)
  await audit(tx, actor, { action: 'delete_test', entity: 'test', entityId: t.id, after: { title: t.title } })
}

// ---- the student's own ticks on the syllabus

/** The student marks a topic of their course done (or not). Once their trainer ticked it too, it is locked. */
export async function markMyTopic(tx: Tx, actor: Actor, registrationId: string, topicId: string, done: boolean) {
  if (actor.role !== 'student') throw new Error('Only the student marks their own syllabus')
  const [r] = (await tx.execute<{ id: string; branch_id: string; course_id: string | null; status: string }>(sql`
    select id, branch_id, course_id, status::text from registrations where id = ${uuid.parse(registrationId)}`)).rows // the student rule: only their own
  if (!r) throw new Error('Registration not found')
  const [t] = (await tx.execute(sql`select 1 from course_topics where id = ${uuid.parse(topicId)} and course_id = ${r.course_id}::uuid`)).rows
  if (!t) throw new Error('This topic is not in your course')
  const [byTrainer] = (await tx.execute(sql`select 1 from v_trainer_topics where registration_id = ${r.id} and topic_id = ${topicId} limit 1`)).rows
  const [mine] = (await tx.execute(sql`select 1 from student_topics where registration_id = ${r.id} and topic_id = ${topicId}`)).rows
  if (!done) {
    if (mine && byTrainer) throw new Error('Locked: you and your trainer both marked this topic complete')
    await tx.execute(sql`delete from student_topics where registration_id = ${r.id} and topic_id = ${topicId}`)
    return
  }
  if (r.status !== 'active' && r.status !== 'on_hold') throw new Error('Only a running course can be ticked')
  await tx.execute(sql`insert into student_topics (registration_id, topic_id, branch_id) values (${r.id}, ${topicId}, ${r.branch_id}) on conflict do nothing`)
}

// ---- notes

const noteInput = z.object({
  batchId: uuid.nullable().optional(),
  title: z.string().trim().min(2, 'Give the note a title').max(150),
  body: z.preprocess((v) => (v == null ? null : String(v).trim() || null), z.string().max(5000).nullable()),
  url: z.preprocess((v) => (v == null ? null : String(v).trim() || null), z.string().url('The link must start with http:// or https://').max(1000).refine((u) => /^https?:\/\//i.test(u), 'The link must start with http:// or https://').nullable()),
  shareStudents: z.boolean(),
  shareTrainers: z.boolean(),
})
export type NoteInput = z.input<typeof noteInput>

export async function createNote(tx: Tx, actor: Actor, raw: NoteInput, file?: { fileName: string; bytes: Buffer } | null) {
  if (!canTeach(actor)) throw new Error('Forbidden: notes')
  const v = noteInput.parse(raw)
  if (!v.url && !v.body && !file) throw new Error('Add a link, some text or a file')
  if (v.shareStudents && !v.batchId) throw new Error('Pick the batch whose students get this note')
  const b = v.batchId ? await teachBatch(tx, actor, v.batchId) : null
  const branchId = b?.branch_id ?? actor.branchId
  if (!branchId) throw new Error('Pick the branch first (top left)')
  let f: { name: string; mime: string; bytes: Buffer } | null = null
  if (file && file.bytes.length) {
    if (file.bytes.length > 10 * 1024 * 1024) throw new Error('Files must be 10 MB or smaller')
    const mime = sniffMime(file.bytes)
    if (!mime) throw new Error('Upload a PDF or a picture (JPG, PNG, WebP); for other files share a link')
    f = { name: (file.fileName.trim() || 'notes').slice(0, 200).replace(/[\/\r\n"]/g, '_'), mime, bytes: file.bytes }
  }
  const [n] = (await tx.execute<{ id: string }>(sql`
    insert into notes (branch_id, batch_id, course_id, title, body, url, file_name, mime, size_bytes, data, share_students, share_trainers, created_by)
    values (${branchId}, ${b?.id ?? null}, ${b?.course_id ?? null}, ${v.title}, ${v.body}, ${v.url}, ${f?.name ?? null}, ${f?.mime ?? null}, ${f?.bytes.length ?? null}, ${f?.bytes ?? null}, ${v.shareStudents}, ${v.shareTrainers}, ${actor.userId}) returning id`)).rows
  await audit(tx, actor, { action: 'create', entity: 'note', entityId: n.id, after: { title: v.title, batchId: b?.id ?? null } })
  return n
}

/** Staff: their own notes, their batches', and every note shared with trainers. A student: their batches' (RLS). */
export async function listNotes(tx: Tx, actor: Actor, batchId?: string | null): Promise<NoteRow[]> {
  const rows = (await tx.execute<{ id: string; title: string; body: string | null; url: string | null; file_name: string | null; size_bytes: number | null; batch: string | null; batch_id: string | null; share_students: boolean; share_trainers: boolean; by: string | null; created_by: string; created_at: string }>(sql`
    select n.id, n.title, n.body, n.url, n.file_name, n.size_bytes, b.name as batch, n.batch_id, n.share_students, n.share_trainers, u.name as by, n.created_by, n.created_at
    from notes n left join batches b on b.id = n.batch_id left join users u on u.id = n.created_by
    where n.deleted_at is null ${batchId ? sql`and n.batch_id = ${uuid.parse(batchId)}` : sql``}
    order by n.created_at desc limit 300`)).rows
  return rows.map((n) => ({ id: n.id, title: n.title, body: n.body, url: n.url, fileName: n.file_name, size: n.size_bytes, batch: n.batch, batchId: n.batch_id, shareStudents: n.share_students, shareTrainers: n.share_trainers, by: n.by, mine: n.created_by === actor.userId, at: new Date(n.created_at).toISOString() }))
}

/** The trainer who shared a note changes it: title, text, link and who sees it (a new file replaces the old one). */
export async function updateNote(tx: Tx, actor: Actor, id: string, raw: NoteInput, file?: { fileName: string; bytes: Buffer } | null) {
  if (!canTeach(actor)) throw new Error('Forbidden: notes')
  const v = noteInput.parse(raw)
  const [n] = (await tx.execute<{ id: string; batch_id: string | null; file_name: string | null; title: string }>(sql`
    select id, batch_id, file_name, title from notes where id = ${uuid.parse(id)} and deleted_at is null and (created_by = ${actor.userId} or ${managesTeaching(actor)}) for update`)).rows
  if (!n) throw new Error('Only who shared a note changes it')
  let f: { name: string; mime: string; bytes: Buffer } | null = null
  if (file && file.bytes.length) {
    if (file.bytes.length > 10 * 1024 * 1024) throw new Error('Files must be 10 MB or smaller')
    const mime = sniffMime(file.bytes)
    if (!mime) throw new Error('Upload a PDF or a picture (JPG, PNG, WebP); for other files share a link')
    f = { name: (file.fileName.trim() || 'notes').slice(0, 200).replace(/[\/\r\n"]/g, '_'), mime, bytes: file.bytes }
  }
  if (!v.url && !v.body && !f && !n.file_name) throw new Error('Add a link, some text or a file')
  if (v.shareStudents && !n.batch_id) throw new Error('This note has no batch, so it can only be shared with trainers')
  await tx.execute(sql`update notes set title = ${v.title}, body = ${v.body}, url = ${v.url}, share_students = ${v.shareStudents}, share_trainers = ${v.shareTrainers}
    ${f ? sql`, file_name = ${f.name}, mime = ${f.mime}, size_bytes = ${f.bytes.length}, data = ${f.bytes}` : sql``} where id = ${n.id}`)
  await audit(tx, actor, { action: 'update', entity: 'note', entityId: n.id, before: { title: n.title }, after: { title: v.title } })
}

export async function deleteNote(tx: Tx, actor: Actor, id: string) {
  const [n] = (await tx.execute<{ id: string }>(sql`update notes set deleted_at = now(), deleted_by = ${actor.userId} where id = ${uuid.parse(id)} and deleted_at is null and (created_by = ${actor.userId} or ${managesTeaching(actor)}) returning id`)).rows
  if (!n) throw new Error('Only who shared a note removes it')
}

export async function noteFile(tx: Tx, id: string) {
  if (!uuid.safeParse(id).success) return null
  const [f] = (await tx.execute<{ file_name: string; mime: string; data: Buffer }>(sql`select file_name, mime, data from notes where id = ${id} and data is not null and deleted_at is null`)).rows
  return f ?? null
}

// ---- the trainer's calendar

/** One entry on the teaching calendar: a class held, a class still to come (from the batch's days), or a test. */
export type CalendarDay = { kind: 'class' | 'planned' | 'test'; date: string; batch: string; batchId: string; topic: string | null; present: number; marked: number; members: number; time: string | null; maxScore?: number; graded?: number }
/** The month across the trainer's batches (or the branch's, for a manager): classes held, classes coming up, tests. */
export async function teachingCalendar(tx: Tx, actor: Actor, month: string): Promise<CalendarDay[]> {
  if (!canTeach(actor)) throw new Error('Forbidden: teaching')
  const m = /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? month : monthIST()
  const mine = can(actor, 'all', 'batch') ? sql`` : sql`and b.trainer_id = ${actor.userId}`
  const time = sql`case when b.start_time is not null then to_char(b.start_time, 'HH24:MI') || '–' || to_char(b.end_time, 'HH24:MI') end`
  const members = sql`(select count(*)::int from batch_members x where x.batch_id = b.id)`
  type Row = { kind: CalendarDay['kind']; date: string; batch: string; batch_id: string; topic: string | null; present: number; marked: number; members: number; time: string | null; max_score: number | null; graded: number | null }
  const rows = (await tx.execute<Row>(sql`
    select 'class' as kind, s.session_date::text as date, b.name as batch, b.id as batch_id, s.topic,
      (select count(*)::int from attendance a where a.session_id = s.id and a.present) as present,
      (select count(*)::int from attendance a where a.session_id = s.id) as marked, ${members} as members, ${time} as time, null::int as max_score, null::int as graded
    from class_sessions s join batches b on b.id = s.batch_id
    where to_char(s.session_date, 'YYYY-MM') = ${m} ${mine}
    union all
    select 'planned', d::date::text, b.name, b.id, null, 0, 0, ${members}, ${time}, null, null
    from batches b cross join generate_series(${m + '-01'}::date, (${m + '-01'}::date + interval '1 month' - interval '1 day'), interval '1 day') d
    where b.is_active and d::date >= current_date and (b.start_date is null or d::date >= b.start_date)
      and extract(isodow from d)::int = any(coalesce(b.days, '{}'))
      and not exists (select 1 from class_sessions s where s.batch_id = b.id and s.session_date = d::date) ${mine}
    union all
    select 'test', t.test_date::text, b.name, b.id, t.title, 0, 0, ${members}, null, t.max_score,
      (select count(*)::int from assessments a where a.test_id = t.id and a.score is not null)
    from tests t join batches b on b.id = t.batch_id
    where to_char(t.test_date, 'YYYY-MM') = ${m} ${mine}
    order by 2, 9 nulls last`)).rows
  return rows.map((r) => ({ kind: r.kind, date: r.date, batch: r.batch, batchId: r.batch_id, topic: r.topic, present: r.present, marked: r.marked, members: r.members, time: r.time, ...(r.kind === 'test' ? { maxScore: r.max_score ?? 0, graded: r.graded ?? 0 } : {}) }))
}

// ---- help from trainers (project / doubts / career)

export const HELP_KINDS = [
  { key: 'project', label: 'Project help' }, { key: 'doubt', label: 'A topic I am stuck on' },
  { key: 'career', label: 'Career & interview' }, { key: 'other', label: 'Something else' },
] as const
export type HelpKind = (typeof HELP_KINDS)[number]['key']
export type HelpOffer = { trainerId: string; trainer: string; branch: string | null; message: string | null; at: string; email?: string | null }
export type HelpRequest = {
  id: string; no: string; kind: string; title: string; details: string; status: 'open' | 'assigned' | 'done' | 'cancelled'; at: string
  student: string; course: string | null; branch: string | null; offers: HelpOffer[]; chosen: HelpOffer | null; iOffered: boolean; mineChosen: boolean
  studentContact?: { email: string | null } | null
}

const helpInput = z.object({
  kind: z.enum(HELP_KINDS.map((k) => k.key) as [HelpKind, ...HelpKind[]]),
  title: z.string().trim().min(3, 'Give it a short title').max(150),
  details: z.string().trim().min(5, 'Tell the trainers what you need').max(4000),
  registrationId: uuid.nullable().optional(),
})
export type HelpInput = z.input<typeof helpInput>

export async function askForHelp(tx: Tx, actor: Actor, raw: HelpInput) {
  if (!isStudent(actor) || !actor.personId) throw new Error('Only a student asks for help here')
  const v = helpInput.parse(raw)
  const [reg] = (await tx.execute<{ id: string; branch_id: string }>(sql`select id, branch_id from registrations ${v.registrationId ? sql`where id = ${v.registrationId}` : sql``} order by created_at desc limit 1`)).rows
  if (!reg) throw new Error('No enrolment found on your account')
  const [h] = (await tx.execute<{ id: string; request_no: string }>(sql`
    insert into help_requests (branch_id, registration_id, person_id, created_by, kind, title, details) values (${reg.branch_id}, ${reg.id}, ${actor.personId}, ${actor.userId}, ${v.kind}, ${v.title}, ${v.details}) returning id, request_no`)).rows
  await audit(tx, actor, { action: 'ask_help', entity: 'help_request', entityId: h.id, after: { kind: v.kind, title: v.title } })
  return { id: h.id, no: h.request_no }
}

/** Who is e-mailed about a help request: on a new one, the trainers and academic managers of the student's branch and
 * the trainers of the student's batches (none there: every branch's, as all of them may offer); once the student
 * chooses, the chosen trainer. */
export type HelpMail = { to: string; subject: string; body: string; branchId: string }
export async function helpMails(requestId: string, event: 'new' | 'chosen', origin: string): Promise<HelpMail[]> {
  return withSystem(async (sys) => {
    const [h] = (await sys.execute<{ request_no: string; kind: string; title: string; details: string; branch_id: string; registration_id: string | null; chosen_trainer_id: string | null; student: string; course: string | null; branch: string | null }>(sql`
      select h.request_no, h.kind, h.title, h.details, h.branch_id, h.registration_id, h.chosen_trainer_id, trim(p.first_name || ' ' || coalesce(p.last_name, '')) as student,
        coalesce(c.title, r.custom_course_title) as course, b.name as branch
      from help_requests h join persons p on p.id = h.person_id left join registrations r on r.id = h.registration_id left join courses c on c.id = r.course_id left join branches b on b.id = h.branch_id
      where h.id = ${uuid.parse(requestId)}`)).rows
    if (!h) return []
    const teaches = sql`exists (select 1 from user_roles ur join roles ro on ro.key = ur.role where ur.user_id = u.id and 'teaching:read' = any(ro.permissions))`
    let to = (await sys.execute<{ email: string; name: string }>(event === 'chosen'
      ? sql`select email, name from users where id = ${h.chosen_trainer_id} and is_active and deleted_at is null`
      : sql`select distinct u.email, u.name from users u where u.is_active and u.deleted_at is null and (
          u.id in (select b.trainer_id from batch_members m join batches b on b.id = m.batch_id where m.registration_id = ${h.registration_id})
          or (u.branch_id = ${h.branch_id} and ${teaches}))
        limit 50`)).rows
    if (!to.length && event === 'new') to = (await sys.execute<{ email: string; name: string }>(sql`select u.email, u.name from users u where u.is_active and u.deleted_at is null and ${teaches} limit 50`)).rows
    const kind = HELP_KINDS.find((k) => k.key === h.kind)?.label ?? h.kind
    const about = `${h.student}${h.course ? `, ${h.course}` : ''}${h.branch ? ` (${h.branch})` : ''}`
    const details = h.details.length > 600 ? `${h.details.slice(0, 600)}…` : h.details
    const t = await resolveTemplate(sys, event === 'chosen' ? 'help_chosen_email' : 'help_request_email', h.branch_id)
    return to.filter((u) => u.email).map((u) => {
      const vars = { trainer: u.name, student: about, kind, request_no: h.request_no, title: h.title, details, link: mailButton('Open Project Help', `${origin}/project-help`) }
      return { to: u.email, branchId: h.branch_id, subject: fillTemplate(t.subject, vars), body: fillTemplate(t.body, vars) }
    })
  })
}

/**
 * Help requests. A student: their own, with every trainer's offer and (once chosen) the trainer's contact.
 * A trainer: open ones from every branch, and those they offered on or were chosen for (with the student's contact).
 */
export async function listHelp(tx: Tx, actor: Actor): Promise<HelpRequest[]> {
  const student = isStudent(actor)
  if (!student && !can(actor, 'read', 'teaching')) throw new Error('Forbidden: help requests') // offering help needs Teach
  const reqs = (await tx.execute<{ id: string; request_no: string; kind: string; title: string; details: string; status: HelpRequest['status']; created_at: string; person_id: string; chosen_trainer_id: string | null; registration_id: string | null; branch_id: string }>(sql`
    select h.id, h.request_no, h.kind, h.title, h.details, h.status, h.created_at, h.person_id, h.chosen_trainer_id, h.registration_id, h.branch_id from help_requests h
    ${student ? sql`` : sql`where h.status = 'open' or h.chosen_trainer_id = ${actor.userId} or exists (select 1 from help_offers o where o.request_id = h.id and o.trainer_id = ${actor.userId})`}
    order by (h.status = 'open') desc, h.created_at desc limit 200`)).rows
  if (!reqs.length) return []
  const ids = sql.join(reqs.map((r) => sql`${r.id}::uuid`), sql`, `)
  // names and contacts across branches: read on the server's own connection, for exactly these requests
  const info = await withSystem(async (sys) => ({
    offers: (await sys.execute<{ request_id: string; trainer_id: string; trainer: string; email: string; branch: string | null; message: string | null; created_at: string }>(sql`
      select o.request_id, o.trainer_id, u.name as trainer, u.email, b.name as branch, o.message, o.created_at
      from help_offers o join users u on u.id = o.trainer_id left join branches b on b.id = u.branch_id where o.request_id in (${ids}) order by o.created_at`)).rows,
    people: (await sys.execute<{ request_id: string; student: string; email: string | null; course: string | null; branch: string | null }>(sql`
      select h.id as request_id, trim(p.first_name || ' ' || coalesce(p.last_name, '')) as student, p.email, coalesce(c.title, r.custom_course_title) as course, b.name as branch
      from help_requests h join persons p on p.id = h.person_id left join registrations r on r.id = h.registration_id left join courses c on c.id = r.course_id left join branches b on b.id = h.branch_id
      where h.id in (${ids})`)).rows,
  }))
  return reqs.map((h) => {
    const who = info.people.find((p) => p.request_id === h.id)
    const offers = info.offers.filter((o) => o.request_id === h.id)
    const chosenRow = h.chosen_trainer_id ? offers.find((o) => o.trainer_id === h.chosen_trainer_id) : null
    const toOffer = (o: (typeof offers)[number], contact: boolean): HelpOffer => ({ trainerId: o.trainer_id, trainer: o.trainer, branch: o.branch, message: o.message, at: new Date(o.created_at).toISOString(), ...(contact ? { email: o.email } : {}) })
    const mineChosen = !student && h.chosen_trainer_id === actor.userId
    return {
      id: h.id, no: h.request_no, kind: h.kind, title: h.title, details: h.details, status: h.status, at: new Date(h.created_at).toISOString(),
      student: student ? 'You' : who?.student ?? 'Student', course: who?.course ?? null, branch: who?.branch ?? null,
      // a trainer sees who else offered (names only); the student sees every offer
      offers: offers.map((o) => toOffer(o, false)),
      chosen: chosenRow ? toOffer(chosenRow, student || mineChosen) : null,
      iOffered: !student && offers.some((o) => o.trainer_id === actor.userId),
      mineChosen,
      studentContact: mineChosen ? { email: who?.email ?? null } : null,
    }
  })
}

export async function offerHelp(tx: Tx, actor: Actor, requestId: string, message: string | null) {
  if (isStudent(actor) || !canTeach(actor)) throw new Error('Only a trainer offers help')
  // read, not locked: a trainer of another branch may see the request but not change it (a lock needs that right)
  const [h] = (await tx.execute<{ status: string }>(sql`select status from help_requests where id = ${uuid.parse(requestId)}`)).rows
  if (!h) throw new Error('Request not found')
  if (h.status !== 'open') throw new Error('This request already has a trainer')
  await tx.execute(sql`insert into help_offers (request_id, trainer_id, message) values (${requestId}, ${actor.userId}, ${message?.trim().slice(0, 1000) || null}) on conflict (request_id, trainer_id) do update set message = excluded.message`)
  await audit(tx, actor, { action: 'offer_help', entity: 'help_request', entityId: requestId })
}

export async function withdrawOffer(tx: Tx, actor: Actor, requestId: string) {
  const [h] = (await tx.execute<{ status: string; chosen_trainer_id: string | null }>(sql`select status, chosen_trainer_id from help_requests where id = ${uuid.parse(requestId)}`)).rows
  if (!h) throw new Error('Request not found')
  if (h.chosen_trainer_id === actor.userId && h.status === 'assigned') throw new Error('The student chose you: mark it done, or ask the student to pick someone else')
  await tx.execute(sql`delete from help_offers where request_id = ${requestId} and trainer_id = ${actor.userId}`)
}

/** The student picks one of the trainers who offered; the others are told no by the request moving on. */
export async function chooseHelper(tx: Tx, actor: Actor, requestId: string, trainerId: string) {
  if (!isStudent(actor)) throw new Error('Only the student chooses')
  const [h] = (await tx.execute<{ status: string }>(sql`select status from help_requests where id = ${uuid.parse(requestId)} for update`)).rows
  if (!h) throw new Error('Request not found')
  if (h.status !== 'open') throw new Error('A trainer is already chosen')
  const [o] = (await tx.execute(sql`select 1 from help_offers where request_id = ${requestId} and trainer_id = ${uuid.parse(trainerId)}`)).rows
  if (!o) throw new Error('This trainer has not offered to help')
  await tx.execute(sql`update help_requests set status = 'assigned', chosen_trainer_id = ${trainerId}, updated_at = now() where id = ${requestId}`)
  await audit(tx, actor, { action: 'choose_helper', entity: 'help_request', entityId: requestId, after: { trainerId } })
}

/** Done (by the student or the chosen trainer), or cancelled by the student. */
export async function closeHelp(tx: Tx, actor: Actor, requestId: string, outcome: 'done' | 'cancelled') {
  const [h] = (await tx.execute<{ status: string; chosen_trainer_id: string | null }>(sql`select status, chosen_trainer_id from help_requests where id = ${uuid.parse(requestId)} for update`)).rows
  if (!h) throw new Error('Request not found')
  if (!isStudent(actor) && (outcome === 'cancelled' || h.chosen_trainer_id !== actor.userId)) throw new Error('Only the chosen trainer marks it done')
  if (h.status === 'done' || h.status === 'cancelled') throw new Error(`This request is already ${h.status}`)
  await tx.execute(sql`update help_requests set status = ${outcome}, updated_at = now() where id = ${requestId}`)
}

/** Office view of one student's help requests: what they asked, who offered, and the trainer who took it. */
export type StudentHelpRow = { id: string; no: string; kind: string; title: string; details: string; status: 'open' | 'assigned' | 'done' | 'cancelled'; at: string; offers: string[]; trainer: string | null; trainerBranch: string | null; trainerEmail: string | null }
export async function studentHelp(tx: Tx, actor: Actor, registrationId: string): Promise<StudentHelpRow[]> {
  if (!can(actor, 'read', 'registration')) throw new Error('Forbidden: students')
  const id = uuid.parse(registrationId)
  // the registration must be one this person can see (RLS: their branch; every branch for head office)
  const [reg] = (await tx.execute<{ person_id: string }>(sql`select person_id from registrations where id = ${id}`)).rows
  if (!reg) throw new Error('Student not found')
  const reqs = (await tx.execute<{ id: string; request_no: string; kind: string; title: string; details: string; status: StudentHelpRow['status']; created_at: string; chosen_trainer_id: string | null }>(sql`
    select id, request_no, kind, title, details, status, created_at, chosen_trainer_id from help_requests where person_id = ${reg.person_id} order by created_at desc`)).rows
  if (!reqs.length) return []
  const ids = sql.join(reqs.map((r) => sql`${r.id}::uuid`), sql`, `)
  // trainers can be of any branch: names read on the server's own connection, for exactly these requests
  const offers = await withSystem(async (sys) => (await sys.execute<{ request_id: string; trainer_id: string; trainer: string; email: string; branch: string | null }>(sql`
    select o.request_id, o.trainer_id, u.name as trainer, u.email, b.name as branch
    from help_offers o join users u on u.id = o.trainer_id left join branches b on b.id = u.branch_id where o.request_id in (${ids}) order by o.created_at`)).rows)
  return reqs.map((h) => {
    const mine = offers.filter((o) => o.request_id === h.id)
    const chosen = mine.find((o) => o.trainer_id === h.chosen_trainer_id)
    return { id: h.id, no: h.request_no, kind: HELP_KINDS.find((k) => k.key === h.kind)?.label ?? h.kind, title: h.title, details: h.details, status: h.status, at: new Date(h.created_at).toISOString(),
      offers: mine.map((o) => o.trainer), trainer: chosen?.trainer ?? null, trainerBranch: chosen?.branch ?? null, trainerEmail: chosen?.email ?? null }
  })
}

// ---- bulk: many topics, many students, many days at once (Class Management / My Classes)

/** The class of a day (made when there is none) without touching the topics recorded for it: bulk attendance. */
export async function ensureSession(tx: Tx, actor: Actor, batchId: string, date: string) {
  const d = isoDate.parse(date)
  const b = await markBatch(tx, actor, batchId, d)
  const [s] = (await tx.execute<{ id: string }>(sql`
    insert into class_sessions (batch_id, branch_id, session_date, created_by) values (${b.id}, ${b.branch_id}, ${d}, ${actor.userId})
    on conflict (batch_id, session_date) do update set session_date = excluded.session_date returning id`)).rows
  return s.id
}

/**
 * Many syllabus topics ticked done for the whole batch on one day (or unticked, coveredOn null). Topics a student has
 * confirmed are locked and left as they are; the result says how many changed and how many were locked.
 */
export async function setTopicsCovered(tx: Tx, actor: Actor, batchId: string, topicIds: string[], coveredOn: string | null) {
  const b = await markBatch(tx, actor, batchId)
  const ids = [...new Set(z.array(uuid).max(300).parse(topicIds))]
  if (coveredOn && isoDate.parse(coveredOn) > new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })) throw new Error('A topic can be marked taught today or on an earlier day')
  const locked = new Set(await lockedTopics(tx, b.id))
  let changed = 0, skipped = 0
  for (const id of ids) {
    if (locked.has(id)) { skipped++; continue }
    await setTopicCovered(tx, actor, b.id, id, coveredOn)
    changed++
  }
  await audit(tx, actor, { action: coveredOn ? 'bulk_tick_topics' : 'bulk_untick_topics', entity: 'batch', entityId: b.id, after: { changed, locked: skipped, coveredOn } })
  return { changed, locked: skipped }
}

/** The same topics ticked (or unticked) for several students of the batch at once (each on their own syllabus). */
export async function setStudentsTopics(tx: Tx, actor: Actor, batchId: string, registrationIds: string[], topicIds: string[], coveredOn: string | null) {
  const who = [...new Set(z.array(uuid).min(1, 'Pick the students').max(500).parse(registrationIds))]
  if (coveredOn && isoDate.parse(coveredOn) > new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })) throw new Error('A topic can be marked taught today or on an earlier day')
  let students = 0
  const failed: string[] = []
  for (const rid of who) {
    try {
      await tx.execute(sql`savepoint bulk_student`)
      // a student on another course gets only the topics that are in their own syllabus
      await setStudentTopics(tx, actor, batchId, rid, topicIds, coveredOn, true)
      await tx.execute(sql`release savepoint bulk_student`)
      students++
    } catch (e) {
      await tx.execute(sql`rollback to savepoint bulk_student`)
      failed.push(e instanceof Error ? e.message : String(e))
    }
  }
  return { students, failed: failed.length, reason: failed[0] ?? null }
}
