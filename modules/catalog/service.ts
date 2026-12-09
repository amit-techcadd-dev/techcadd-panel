// Read side of the catalogs (P3): every dropdown in the UI comes from here.
import { and, asc, eq, isNull, sql } from 'drizzle-orm'
import { z } from 'zod'
import { audit } from '@/lib/audit'
import { assertCan, can } from '@/lib/auth/permissions'
import { cached } from '@/lib/cache'
import { courses, departments, leadCategories, lookups, waCampaigns } from '@/lib/db/schema'
import type { Actor, Tx } from '@/lib/db/withTenant'
import { canRequestCategory } from '@/modules/catalog/categories'
import { DURATION_UNITS, weeksOf } from '@/lib/course-duration'

export type Catalogs = {
  departments: { id: string; name: string }[]
  courses: { id: string; title: string; departmentId: string; baseFee: number; durationWeeks: number | null; durationValue: number | null; durationUnit: string | null }[] // baseFee = the course's actual fee, paise
  sources: { id: string; value: string }[]
  classModes: { id: string; value: string }[]
  occupationTypes: { id: string; value: string }[]
  notJoinedReasons: { id: string; value: string }[]
  paymentModes: { id: string; value: string }[]
  /** Lead categories in use (head office keeps the list on the Lead Categories page). */
  leadCategories: { id: string; value: string }[]
  /** Every branch (names only), for "which branch is the lead interested in". */
  branches: { id: string; code: string; name: string }[]
}

export async function loadCatalogs(tx: Tx): Promise<Catalogs> {
  const all = await tx.select().from(lookups).where(eq(lookups.isActive, true)).orderBy(asc(lookups.sortOrder))
  const of = (kind: string) => all.filter((l) => l.kind === kind).map((l) => ({ id: l.id, value: l.value }))
  return {
    departments: (await tx.select().from(departments).where(and(eq(departments.isActive, true), eq(departments.status, 'approved'))).orderBy(asc(departments.sortOrder))).map((d) => ({ id: d.id, name: d.name })),
    courses: (await tx.select().from(courses).where(and(eq(courses.isActive, true), eq(courses.status, 'approved'))).orderBy(asc(courses.title))).map((c) => ({ id: c.id, title: c.title, departmentId: c.departmentId, baseFee: c.baseFee, durationWeeks: c.durationWeeks, durationValue: c.durationValue, durationUnit: c.durationUnit })),
    sources: of('enquiry_source'),
    classModes: of('class_mode'),
    occupationTypes: of('occupation_type'),
    notJoinedReasons: of('not_joined_reason'),
    paymentModes: of('payment_mode'),
    leadCategories: (await tx.select().from(leadCategories).where(eq(leadCategories.isActive, true)).orderBy(asc(leadCategories.sortOrder), asc(leadCategories.name))).map((c) => ({ id: c.id, value: c.name })),
    branches: (await tx.execute<{ id: string; code: string; name: string }>(sql`select id, code, name from branch_options()`)).rows.map((b) => ({ id: b.id, code: b.code, name: b.name })),
  }
}

/** loadCatalogs for pages. The same for every login (these lists are readable by all, branch_options() lists every
 *  branch), so it is kept in the shared cache, which any write empties. Code that has just written uses loadCatalogs. */
export const cachedCatalogs = (tx: Tx) => cached('catalogs', () => loadCatalogs(tx))

export const createCourseInput = z.object({
  departmentId: z.string().uuid(),
  title: z.string().trim().min(2).max(120),
  baseFee: z.number().int().nonnegative(), // paise
  durationWeeks: z.number().int().positive().optional().nullable(),
  // the length as stated ("3 months"): durationWeeks is then worked out from it
  durationValue: z.number().int().positive().max(5000).optional().nullable(),
  durationUnit: z.enum(DURATION_UNITS).optional().nullable(),
  skills: z.preprocess((v) => (v == null ? null : String(v).trim() || null), z.string().max(600).nullable()).optional(), // tools / skills taught: {{skills}} in internship letters
})
export type CreateCourseInput = z.input<typeof createCourseInput>

const isSuper = (a: Actor) => a.role === 'super_admin'
/** Head office adds courses; a branch admin may add one too, which waits for head office to approve it. */
export const canAddCourse = (a: Actor) => can(a, 'create', 'catalog') || canRequestCategory(a)

export async function createCourse(tx: Tx, actor: Actor, raw: CreateCourseInput) {
  if (!canAddCourse(actor)) throw new Error('Forbidden: create catalog')
  const input = createCourseInput.parse(raw)
  const [dup] = await tx.select({ status: courses.status }).from(courses).where(and(eq(courses.departmentId, input.departmentId), sql`lower(${courses.title}) = lower(${input.title})`, isNull(courses.deletedAt))) // a deleted course (in the Recycle Bin) does not hold its name
  if (dup) throw new Error(dup.status === 'pending' ? 'This course is already waiting for head office to approve it' : 'This course already exists in this category')
  const head = isSuper(actor)
  const stated = input.durationValue && input.durationUnit ? { durationValue: input.durationValue, durationUnit: input.durationUnit, durationWeeks: weeksOf(input.durationValue, input.durationUnit) } : { durationValue: null, durationUnit: null }
  const [c] = await tx.insert(courses).values({
    ...input, ...stated,
    ...(head ? { status: 'approved', decidedBy: actor.userId, decidedAt: new Date() } : { status: 'pending', requestedBy: actor.userId, requestedBranchId: actor.branchId, requestedAt: new Date() }),
  }).returning()
  await audit(tx, actor, { action: head ? 'create' : 'request', entity: 'course', entityId: c.id, after: input })
  return { ...c, pending: !head }
}

/** Head office approves (or turns down, with a reason) a course a branch added. Only approved courses can be picked. */
export async function decideCourse(tx: Tx, actor: Actor, id: string, approve: boolean, reason?: string) {
  if (!can(actor, 'approve', 'catalog')) throw new Error('Approving courses needs “Approve” (Courses & lists)')
  const [cur] = await tx.select().from(courses).where(eq(courses.id, id)).for('update')
  if (!cur) throw new Error('Course not found')
  if (cur.status !== 'pending') throw new Error(`This course is already ${cur.status}`)
  if (!approve && !reason?.trim()) throw new Error('Give the reason for turning it down')
  await tx.update(courses).set({ status: approve ? 'approved' : 'rejected', decidedBy: actor.userId, decidedAt: new Date(), rejectionReason: approve ? null : reason!.trim() }).where(eq(courses.id, id))
  await audit(tx, actor, { action: approve ? 'approve' : 'reject', entity: 'course', entityId: id, after: { reason: reason ?? null } })
}

export type CourseListRow = {
  id: string; title: string; baseFee: number; durationWeeks: number | null; durationValue: number | null; durationUnit: string | null; skills: string | null; department: string; departmentId: string
  status: 'approved' | 'pending' | 'rejected'; requestedBranch: string | null; rejectionReason: string | null
  topics: number; syllabusFile: boolean
}

/** Approved courses, plus those waiting for approval: all of them for head office, a branch's own for the branch. */
export async function listCourses(tx: Tx, actor: Actor): Promise<CourseListRow[]> {
  const rows = (await tx.execute<{ id: string; title: string; base_fee: number; duration_weeks: number | null; duration_value: number | null; duration_unit: string | null; skills: string | null; department: string; department_id: string; status: string; branch: string | null; rejection_reason: string | null; topics: number; has_file: boolean }>(sql`
    select c.id, c.title, c.base_fee, c.duration_weeks, c.duration_value, c.duration_unit, c.skills, d.name as department, c.department_id, c.status, b.name as branch, c.rejection_reason,
      (select count(*)::int from course_topics t where t.course_id = c.id) as topics, exists (select 1 from course_syllabus_files f where f.course_id = c.id) as has_file
    from courses c join departments d on d.id = c.department_id left join branches b on b.id = c.requested_branch_id
    where c.is_active and (c.status = 'approved' or ${isSuper(actor)} or c.requested_branch_id = ${actor.branchId}::uuid)
    order by (c.status = 'pending') desc, d.name, c.title`)).rows
  return rows.map((r) => ({
    id: r.id, title: r.title, baseFee: Number(r.base_fee), durationWeeks: r.duration_weeks, durationValue: r.duration_value, durationUnit: r.duration_unit, skills: r.skills, department: r.department, departmentId: r.department_id,
    status: r.status as CourseListRow['status'], requestedBranch: r.branch, rejectionReason: r.rejection_reason, topics: r.topics, syllabusFile: r.has_file,
  }))
}

/** The tools / skills a course teaches (used for {{skills}} in internship letters). */
export async function updateCourseSkills(tx: Tx, actor: Actor, id: string, skills: string) {
  assertCan(actor, 'update', 'catalog')
  const v = skills.trim().slice(0, 600) || null
  const [c] = await tx.update(courses).set({ skills: v }).where(eq(courses.id, id)).returning({ id: courses.id })
  if (!c) throw new Error('Course not found')
  await audit(tx, actor, { action: 'update', entity: 'course', entityId: id, after: { skills: v } })
}

/** A course's length as stated (null = not set) and the skills it teaches: the Edit course window. */
/** Edit a course: its name, category, base fee, duration and skills (absent fields stay as they are). */
export async function updateCourseDetails(tx: Tx, actor: Actor, id: string, raw: CourseDetailsInput) {
  assertCan(actor, 'update', 'catalog')
  const input = z.object({
    title: z.string().trim().min(2, 'Write the course name').max(200).optional(),
    departmentId: z.string().uuid().optional(),
    baseFee: z.number().int().nonnegative('The fee cannot be less than 0').max(100_000_000).optional(), // paise
    durationValue: z.number().int().positive('The duration must be more than 0').max(5000).nullable(),
    durationUnit: z.enum(DURATION_UNITS).nullable(),
    skills: z.string().max(2000),
  }).parse(raw)
  const set = input.durationValue && input.durationUnit
    ? { durationValue: input.durationValue, durationUnit: input.durationUnit, durationWeeks: weeksOf(input.durationValue, input.durationUnit) }
    : { durationValue: null, durationUnit: null }
  const skills = input.skills.trim().slice(0, 600) || null
  const [before] = await tx.select().from(courses).where(eq(courses.id, id))
  if (!before) throw new Error('Course not found')
  const title = input.title ?? before.title, departmentId = input.departmentId ?? before.departmentId
  if (title.toLowerCase() !== before.title.toLowerCase() || departmentId !== before.departmentId) {
    const [dup] = await tx.select({ id: courses.id }).from(courses).where(and(eq(courses.departmentId, departmentId), sql`lower(${courses.title}) = lower(${title})`, sql`${courses.id} <> ${id}`, isNull(courses.deletedAt)))
    if (dup) throw new Error('Another course in this category already has this name (use Merge courses to join them)')
  }
  const after = { title, departmentId, baseFee: input.baseFee ?? before.baseFee, ...set, skills }
  const [done] = await tx.update(courses).set(after).where(eq(courses.id, id)).returning({ id: courses.id })
  if (!done) throw new Error('Only head office can change this course')
  await audit(tx, actor, { action: 'update', entity: 'course', entityId: id,
    before: { title: before.title, departmentId: before.departmentId, baseFee: before.baseFee, durationValue: before.durationValue, durationUnit: before.durationUnit, durationWeeks: before.durationWeeks, skills: before.skills }, after })
}
export type CourseDetailsInput = { title?: string; departmentId?: string; baseFee?: number; durationValue: number | null; durationUnit: string | null; skills: string }

/**
 * Duplicate courses (the same course under different names) merged into the one to keep: every registration, lead,
 * random call, batch and note of a duplicate moves to it, and certificates issued with a duplicate's name show the kept
 * name (on the verify page and the printed certificate). The kept course takes a duplicate's syllabus, file, skills and duration
 * when it has none of its own. The duplicates are switched off (kept, pointing at the course they went into). Only
 * courses of one category merge, so no certificate changes its department or signatures. Head office only.
 */
export async function mergeCourses(tx: Tx, actor: Actor, raw: { keepId: string; mergeIds: string[] }) {
  if (!isSuper(actor)) throw new Error('Only head office can merge courses')
  const input = z.object({ keepId: z.string().uuid(), mergeIds: z.array(z.string().uuid()).min(1, 'Pick the courses to merge into it').max(50) }).parse(raw)
  const ids = [...new Set(input.mergeIds)].filter((x) => x !== input.keepId)
  if (!ids.length) throw new Error('Pick the courses to merge into it')
  const [keep] = await tx.select().from(courses).where(eq(courses.id, input.keepId)).for('update')
  if (!keep || !keep.isActive || keep.deletedAt) throw new Error('The course to keep was not found')
  if (keep.status !== 'approved') throw new Error('The course to keep must be an approved course')
  const idList = sql.join(ids.map((x) => sql`${x}::uuid`), sql`, `)
  const dups = await tx.select().from(courses).where(sql`${courses.id} in (${idList})`).for('update')
  if (dups.length !== ids.length || dups.some((d) => !d.isActive)) throw new Error('A course to merge was not found (or was already merged)')
  if (dups.some((d) => d.departmentId !== keep.departmentId)) throw new Error('Only courses of the same category can be merged')
  const titles = sql.join(dups.map((d) => sql`${d.title.trim().toLowerCase()}`), sql`, `)
  const moved: Record<string, number> = {}
  for (const t of ['registrations', 'enquiries', 'calls', 'batches', 'notes']) {
    const r = await tx.execute(sql`update ${sql.identifier(t)} set course_id = ${keep.id} where course_id in (${idList})`)
    moved[t] = r.rowCount ?? 0
  }
  // a request waiting with a duplicate's name as its wording takes the kept name. Issued certificates cannot change (the
  // database guards them): the verify page and the printed certificate show the kept name for a merged duplicate's name.
  const regs = sql`(select id from registrations where course_id = ${keep.id})`
  await tx.execute(sql`update certificate_requests set cert_course_title = ${keep.title} where status = 'pending' and registration_id in ${regs} and lower(trim(cert_course_title)) in (${titles})`)
  // what the kept course lacks, from a duplicate that has it
  const [{ n: topics }] = (await tx.execute<{ n: number }>(sql`select count(*)::int as n from course_topics where course_id = ${keep.id}`)).rows
  if (!topics) {
    const [src] = (await tx.execute<{ id: string }>(sql`select course_id as id from course_topics where course_id in (${idList}) group by course_id order by count(*) desc limit 1`)).rows
    if (src) await tx.execute(sql`update course_topics set course_id = ${keep.id} where course_id = ${src.id}`)
  }
  if (!(await tx.execute(sql`select 1 from course_syllabus_files where course_id = ${keep.id}`)).rows.length) {
    const [src] = (await tx.execute<{ id: string }>(sql`select course_id as id from course_syllabus_files where course_id in (${idList}) order by uploaded_at desc limit 1`)).rows
    if (src) await tx.execute(sql`update course_syllabus_files set course_id = ${keep.id} where course_id = ${src.id}`)
  }
  await tx.execute(sql`update syllabus_changes set status = 'withdrawn', updated_at = now() where status = 'pending' and course_id in (${idList})`)
  const fill: Partial<typeof courses.$inferInsert> = {}
  const withSkills = dups.find((d) => d.skills?.trim())
  if (!keep.skills?.trim() && withSkills) fill.skills = withSkills.skills
  const stated = dups.find((d) => d.durationValue && d.durationUnit)
  if (!keep.durationValue && stated && (!keep.durationWeeks || keep.durationWeeks === stated.durationWeeks)) Object.assign(fill, { durationValue: stated.durationValue, durationUnit: stated.durationUnit, durationWeeks: stated.durationWeeks })
  else if (!keep.durationValue && !keep.durationWeeks) { const w = dups.find((d) => d.durationWeeks); if (w) fill.durationWeeks = w.durationWeeks }
  if (Object.keys(fill).length) await tx.update(courses).set(fill).where(eq(courses.id, keep.id))
  await tx.execute(sql`update courses set is_active = false, merged_into = ${keep.id} where id in (${idList}) or merged_into in (${idList})`)
  await audit(tx, actor, { action: 'merge', entity: 'course', entityId: keep.id, after: { kept: keep.title, merged: dups.map((d) => ({ id: d.id, title: d.title })), moved } })
  return { kept: keep.title, merged: dups.length, moved }
}

export type LeadCategoryRow = { id: string; name: string; isActive: boolean; campaignId: string | null; campaign: string | null }

/** Every lead category, including the ones switched off (for the Settings screen). */
export async function listLeadCategories(tx: Tx): Promise<LeadCategoryRow[]> {
  return tx.select({ id: leadCategories.id, name: leadCategories.name, isActive: leadCategories.isActive, campaignId: leadCategories.campaignId, campaign: waCampaigns.label })
    .from(leadCategories).leftJoin(waCampaigns, eq(waCampaigns.id, leadCategories.campaignId)).orderBy(asc(leadCategories.sortOrder), asc(leadCategories.name))
}

/**
 * The AiSensy campaign a category sends (Bulk WhatsApp -> Set up campaigns): one that is switched on, meant for leads,
 * and whose every {{n}} the panel can fill by itself (a "Typed when sending" one cannot go out on its own).
 */
async function checkCategoryCampaign(tx: Tx, id: string) {
  const [w] = await tx.select().from(waCampaigns).where(eq(waCampaigns.id, z.string().uuid('Choose the WhatsApp campaign').parse(id)))
  if (!w || !w.isActive) throw new Error('Choose a WhatsApp campaign that is switched on')
  if (w.audience === 'students') throw new Error(`"${w.label}" is set up for students only: choose one for leads`)
  if (w.params.some((p) => p.field === 'text' || p.field === 'reg_no' || p.field === 'balance')) throw new Error(`"${w.label}" needs details a lead does not have (typed text, registration no or fee): choose a campaign that uses only the name, branch and course`)
  return w.id
}

/** Add a lead category, with the WhatsApp campaign sent to whoever is put in it. A name that was switched off earlier is switched back on instead of being added twice. */
export async function addLeadCategory(tx: Tx, actor: Actor, rawName: string, rawCampaignId: string) {
  assertCan(actor, 'update', 'catalog')
  const name = z.string().trim().min(2, 'Type the category name').max(60).parse(rawName)
  const campaignId = await checkCategoryCampaign(tx, rawCampaignId)
  const [dup] = await tx.select().from(leadCategories).where(sql`lower(${leadCategories.name}) = lower(${name})`)
  if (dup?.isActive) throw new Error('This category already exists')
  if (dup) {
    await tx.update(leadCategories).set({ isActive: true, campaignId }).where(eq(leadCategories.id, dup.id))
    return dup.id
  }
  const [{ n }] = await tx.select({ n: sql<number>`coalesce(max(${leadCategories.sortOrder}), 0)::int` }).from(leadCategories)
  const [c] = await tx.insert(leadCategories).values({ name, sortOrder: n + 1, campaignId }).returning()
  await audit(tx, actor, { action: 'create', entity: 'lead_category', entityId: c.id, after: { name, campaignId } })
  return c.id
}

/** Rename a category, change its WhatsApp campaign, or switch it off/on. Switched off = no longer offered; records that already carry it keep it. */
export async function updateLeadCategory(tx: Tx, actor: Actor, raw: { id: string; name?: string; isActive?: boolean; campaignId?: string }) {
  assertCan(actor, 'update', 'catalog')
  const input = z.object({ id: z.string().uuid(), name: z.string().trim().min(2).max(60).optional(), isActive: z.boolean().optional(), campaignId: z.string().optional() }).parse(raw)
  const campaignId = input.campaignId === undefined ? undefined : await checkCategoryCampaign(tx, input.campaignId)
  const [before] = await tx.select().from(leadCategories).where(eq(leadCategories.id, input.id))
  if (!before) throw new Error('Category not found')
  if (input.name) {
    const [dup] = await tx.select().from(leadCategories).where(sql`lower(${leadCategories.name}) = lower(${input.name}) and ${leadCategories.id} <> ${input.id}`)
    if (dup) throw new Error('Another category already has this name')
  }
  const after = { name: input.name ?? before.name, isActive: input.isActive ?? before.isActive, campaignId: campaignId ?? before.campaignId }
  await tx.update(leadCategories).set(after).where(eq(leadCategories.id, input.id))
  await audit(tx, actor, { action: 'update', entity: 'lead_category', entityId: input.id, before: { name: before.name, isActive: before.isActive, campaignId: before.campaignId }, after })
}

export type LeadCategoryCount = LeadCategoryRow & { calls: number; leads: number; visited: number; total: number }

/**
 * Every category with how many records carry it (what the person may see: their branch, or all for head office).
 * A call that became an enquiry is counted once, as that enquiry.
 */
export async function leadCategoryCounts(tx: Tx): Promise<LeadCategoryCount[]> {
  const res = await tx.execute<{ id: string; name: string; is_active: boolean; campaign_id: string | null; campaign: string | null; calls: number; leads: number; visited: number }>(sql`
    select c.id, c.name, c.is_active, c.campaign_id, (select w.label from wa_campaigns w where w.id = c.campaign_id) as campaign,
      (select count(*)::int from calls k where k.category_id = c.id and k.enquiry_id is null) as calls,
      (select count(*)::int from enquiries e where e.category_id = c.id and not e.visited) as leads,
      (select count(*)::int from enquiries e where e.category_id = c.id and e.visited) as visited
    from lead_categories c order by c.sort_order, c.name`)
  return res.rows.map((r) => ({ id: r.id, name: r.name, isActive: r.is_active, campaignId: r.campaign_id, campaign: r.campaign, calls: r.calls, leads: r.leads, visited: r.visited, total: r.calls + r.leads + r.visited }))
}

export type LeadCategoryMember = {
  kind: 'call' | 'lead' | 'visited'; id: string; ref: string | null; name: string | null; phone: string | null; course: string | null
  status: string | null; interested: boolean | null; interestPct: number | null; nextFollowUp: string | null; at: string; branch: string | null
}

/** One category and everyone in it (random calls, leads, visited enquiries), newest first. Null when the category does not exist. */
export async function leadCategoryMembers(tx: Tx, rawId: string): Promise<{ category: Pick<LeadCategoryRow, 'id' | 'name' | 'isActive'>; members: LeadCategoryMember[] } | null> {
  const id = z.string().uuid().safeParse(rawId)
  if (!id.success) return null
  const [category] = await tx.select({ id: leadCategories.id, name: leadCategories.name, isActive: leadCategories.isActive }).from(leadCategories).where(eq(leadCategories.id, id.data))
  if (!category) return null
  const res = await tx.execute<{ kind: LeadCategoryMember['kind']; id: string; ref: string | null; name: string | null; phone: string | null; course: string | null; status: string | null; interested: boolean | null; interest_pct: number | null; next_follow_up: string | null; at: Date | string; branch: string | null }>(sql`
    select 'call' as kind, k.id, null as ref, trim(p.first_name || ' ' || coalesce(p.last_name, '')) as name, p.phone, coalesce(co.title, d.name) as course,
      k.status as status, k.interested, k.interest_pct, k.follow_up_date::text as next_follow_up, k.called_at as at, b.code as branch
    from calls k left join persons p on p.id = k.person_id left join courses co on co.id = k.course_id left join departments d on d.id = k.department_id left join branches b on b.id = k.branch_id
    where k.category_id = ${id.data} and k.enquiry_id is null
    union all
    select case when e.visited then 'visited' else 'lead' end, e.id, e.enquiry_no, trim(p.first_name || ' ' || coalesce(p.last_name, '')), p.phone, coalesce(co.title, d.name),
      e.status::text, e.interested, e.interest_pct, e.next_follow_up::text, e.created_at, b.code
    from enquiries e join persons p on p.id = e.person_id left join courses co on co.id = e.course_id left join departments d on d.id = e.department_id left join branches b on b.id = e.branch_id
    where e.category_id = ${id.data}
    order by at desc limit 1000`)
  return {
    category,
    members: res.rows.map((r) => ({ kind: r.kind, id: r.id, ref: r.ref, name: r.name, phone: r.phone, course: r.course, status: r.status, interested: r.interested, interestPct: r.interest_pct, nextFollowUp: r.next_follow_up, at: new Date(r.at).toISOString(), branch: r.branch })),
  }
}
