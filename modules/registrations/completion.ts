// Course completion. A registration becomes COMPLETED on its own once everything it was admitted for is done:
//   - the syllabus: every topic of the course is complete — ticked by the trainer of one of the student's batches AND by
//     the student in their portal (a topic counts only when both did; then it is locked);
//   - the course certificate is issued (and not revoked) — it carries the project certificate when one was chosen;
//   - the internship letters picked at admission (or on an internship set up later) are issued: the completion
//     certificate when it was asked for, else the selection letter.
// It is checked after each step that can finish the list (a class's topics, a certificate, a letter).
// It also becomes COMPLETED once its course end date has come AND its certificate is issued (not revoked), whatever else
// is open: at the issue, or by the scheduler's sweep every minute (the date comes later, or it was so already). A manager can
// also mark a course completed by hand, with a reason (e.g. a custom course with no syllabus in the panel), and can
// change a completed one back: then it is not completed by itself again, unless a new certificate is issued after that.
import { sql } from 'drizzle-orm'
import { z } from 'zod'
import { audit } from '@/lib/audit'
import { assertCan } from '@/lib/auth/permissions'
import { auditLogs, registrationEvents, registrations } from '@/lib/db/schema'
import { withSystem, type Actor, type Tx } from '@/lib/db/withTenant'
import { log } from '@/lib/log'

export type Completion = {
  status: string
  syllabus: { covered: number; total: number; done: boolean }
  certificate: { done: boolean; project: boolean }
  internship: { needs: 'none' | 'offer' | 'completion'; done: boolean }
  missing: string[]
  ready: boolean
}

type Row = {
  id: string; status: string; total: number; covered: number; cert: boolean; project: boolean
  wants_offer: boolean; wants_completion: boolean; intern: boolean; offer_issued: boolean; completion_issued: boolean
  over: boolean; reopened: boolean
}

/** The course is over: its end date is today or earlier (never set: the day the certificate was issued). `c` is the certificate. */
const OVER = sql`(coalesce(r.expected_end_date, (c.issued_at at time zone 'Asia/Kolkata')::date) <= (now() at time zone 'Asia/Kolkata')::date)`
/** Someone took this registration out of Completed after the certificate `c` was issued: their choice stands. */
const REOPENED = sql`exists (select 1 from registration_events x where x.registration_id = r.id and x.from_status = 'completed' and x.to_status <> 'completed' and x.at >= c.issued_at)`
const OVER_NOTE = 'Course completed: the course end date has passed and the certificate is issued'

const rowsFor = (tx: Tx, ids: string[]) => tx.execute<Row>(sql`
  select r.id, r.status::text as status, r.project_certificate as project,
    (select count(*)::int from course_topics t where t.course_id = r.course_id) as total,
    -- ticked by the trainer (for the batch or for this student: v_trainer_topics) and by the student
    (select count(distinct vt.topic_id)::int from v_trainer_topics vt join course_topics t on t.id = vt.topic_id and t.course_id = r.course_id
      join student_topics st on st.registration_id = r.id and st.topic_id = vt.topic_id
      where vt.registration_id = r.id) as covered,
    exists (select 1 from certificates c where c.registration_id = r.id and not c.is_revoked) as cert,
    exists (select 1 from certificates c where c.registration_id = r.id and not c.is_revoked and ${OVER}) as over,
    exists (select 1 from certificates c where c.registration_id = r.id and not c.is_revoked and ${REOPENED}) as reopened,
    r.internship_offer as wants_offer, r.internship_completion as wants_completion,
    it.id is not null as intern, coalesce(it.offer_issued_at is not null, false) as offer_issued, coalesce(it.completed_at is not null, false) as completion_issued
  from registrations r
  left join lateral (select i.id, i.offer_issued_at, i.completed_at from internships i where i.registration_id = r.id and i.status <> 'cancelled' order by i.created_at desc limit 1) it on true
  where r.id in (${sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `)})`)

function judge(r: Row): Completion {
  const syllabus = { covered: Math.min(r.covered, r.total), total: r.total, done: r.total > 0 && r.covered >= r.total }
  const needs = r.wants_completion || r.intern ? 'completion' : r.wants_offer ? 'offer' : 'none'
  const internship = { needs, done: needs === 'none' || (needs === 'completion' ? r.completion_issued : r.offer_issued || r.completion_issued) } as Completion['internship']
  const missing: string[] = []
  if (!r.total) missing.push('No syllabus for this course in the panel')
  else if (!syllabus.done) missing.push(`Syllabus: ${syllabus.covered} of ${syllabus.total} topics complete (marked by both the trainer and the student)`)
  if (!r.cert) missing.push(r.project ? 'Course and project certificate not issued' : 'Course certificate not issued')
  if (!internship.done) missing.push(needs === 'completion' ? 'Internship completion certificate not issued' : 'Internship selection letter not issued')
  return { status: r.status, syllabus, certificate: { done: r.cert, project: r.project }, internship, missing, ready: !missing.length }
}

/** Where one registration stands on the way to completion. */
export async function completionStatus(tx: Tx, actor: Actor, registrationId: string): Promise<Completion | null> {
  assertCan(actor, 'read', 'registration')
  const [r] = (await rowsFor(tx, [z.string().uuid().parse(registrationId)])).rows
  return r ? judge(r) : null
}

/** `actor` null = done by the panel itself. `at`: when it was really complete, for the history and the monthly counts (default now). */
async function complete(tx: Tx, actor: Actor | null, id: string, from: string, note: string, at?: Date) {
  const [reg] = await tx.update(registrations).set({ status: 'completed', updatedAt: new Date() }).where(sql`${registrations.id} = ${id} and ${registrations.status} = ${from}`).returning({ branchId: registrations.branchId })
  if (!reg) return false
  await tx.insert(registrationEvents).values({ registrationId: id, branchId: reg.branchId, byUser: actor?.userId ?? null, fromStatus: from as 'active', toStatus: 'completed', note, ...(at ? { at } : {}) })
  const entry = { action: 'transition', entity: 'registration', entityId: id, before: { status: from }, after: { status: 'completed', note } }
  if (actor) await audit(tx, actor, entry)
  else await tx.insert(auditLogs).values({ userId: null, branchId: reg.branchId, ...entry } as never)
  // the trainer's "course complete" request for this student is answered now
  await tx.execute(sql`update course_complete_requests set status = 'done', done_by = ${actor?.userId ?? null}, done_at = now() where registration_id = ${id} and status = 'open'`)
  return true
}

/** Completes every given ACTIVE registration whose list is done. Run on the server's own connection after the step that may have finished it. */
export async function completeIfDone(tx: Tx, actor: Actor, registrationIds: (string | null | undefined)[]) {
  const ids = [...new Set(registrationIds.filter((x): x is string => !!x))]
  if (!ids.length) return []
  const done: string[] = []
  for (const r of (await rowsFor(tx, ids)).rows) {
    const ready = judge(r).ready
    if (r.status !== 'active' || r.reopened || !(ready || r.over)) continue
    if (await complete(tx, actor, r.id, 'active', ready ? 'Course completed: syllabus covered and certificates issued' : OVER_NOTE)) done.push(r.id)
  }
  return done
}

/**
 * Completes ACTIVE registrations whose end date has come and whose certificate is issued (up to `limit`; returns how many).
 * On hold / discontinued ones stay as a person set them. The history carries the day it was really complete (the later of
 * the end date and the issue, never before its last change), so old students do not all count as completed today.
 * Rows held by another server are skipped.
 */
export async function completeOver(tx: Tx, limit = 200) {
  const due = (await tx.execute<{ id: string; at: string }>(sql`
    select r.id, least(now(), greatest(c.issued_at, r.expected_end_date::timestamp at time zone 'Asia/Kolkata',
      (select max(e.at) from registration_events e where e.registration_id = r.id)))::text as at
    from registrations r
    join lateral (select x.issued_at from certificates x where x.registration_id = r.id and not x.is_revoked order by x.issued_at limit 1) c on true
    where r.status = 'active' and r.deleted_at is null and ${OVER} and not ${REOPENED}
    order by r.id limit ${limit} for update of r skip locked`)).rows
  let n = 0
  for (const r of due) if (await complete(tx, null, r.id, 'active', OVER_NOTE, new Date(r.at))) n++
  return n
}

/** The scheduler's step (every minute), in batches so no transaction is long. */
export async function completeOverCourses() {
  let total = 0
  for (let n = 200; n === 200; total += n) n = await withSystem((tx) => completeOver(tx))
  if (total) log.info('course.completed_over', { count: total })
  return total
}

/** A manager marks a course completed by hand, with a reason; what was still missing is kept with it. */
export async function markCompleted(tx: Tx, actor: Actor, raw: { registrationId: string; note: string }) {
  assertCan(actor, 'complete', 'registration')
  const id = z.string().uuid().parse(raw.registrationId)
  const note = z.string().trim().min(3, 'Say why the course is marked completed').max(500).parse(raw.note)
  const [r] = (await rowsFor(tx, [id])).rows
  if (!r) throw new Error('Registration not found')
  if (r.status !== 'active' && r.status !== 'on_hold') throw new Error(`A ${r.status.replace('_', ' ')} registration cannot be marked completed`)
  const missing = judge(r).missing
  await complete(tx, actor, id, r.status, missing.length ? `${note} (marked by hand; still missing: ${missing.join('; ')})` : note)
  return { missing }
}
