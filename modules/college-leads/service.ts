// College leads: people from colleges, kept as they arrived and placed in a branch as a Lead, as Web Leads are:
//   1. quiz / seminar sign-ups of an event that says so (their score goes with them), 2. people who sign up on the open
//   Campus Connect link, 3. leads added by hand (or uploaded). A college with a website is a "site" here.
// Branch: the event's, else the one the college is set to, else by its website or place (as web leads), else it waits
// for head office. As a Lead its source is College, with the college and site shown on Leads.
import { and, eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import { assertCan, can } from '@/lib/auth/permissions'
import { auditLogs, branches, collegeLeads, colleges, eventParticipants, events, type CollegeLeadSource } from '@/lib/db/schema'
import { withBranchReach, type Actor, type Tx } from '@/lib/db/withTenant'
import { log } from '@/lib/log'
import { placeWebEnquiry } from '../enquiries/service'
import { isMobile, normalizePhone } from '../people/phone'
import { matchBranch, NO_MOBILE, siteHostOf } from '../web-leads/service'

export const LEAD_SOURCES: Record<CollegeLeadSource, string> = { quiz: 'Quiz', event: 'Seminar sign-up', signup: 'Open link', manual: 'Added by hand', upload: 'Upload' }
const text = (max: number) => z.preprocess((v) => (v == null ? null : String(v).trim() || null), z.string().max(max).nullable()).optional()
const uuid = z.string().uuid()
const siteLink = (host: string | null | undefined) => (host ? `https://${host}` : null)

type LeadRow = typeof collegeLeads.$inferSelect
type CollegeRow = typeof colleges.$inferSelect

/** The college by its id, its website or its exact name; null when none is known yet. */
export async function findCollege(tx: Tx, c: { id?: string | null; site?: string | null; name?: string | null }): Promise<CollegeRow | null> {
  if (c.id) { const [r] = await tx.select().from(colleges).where(eq(colleges.id, c.id)); if (r) return r }
  const host = siteHostOf(c.site)
  if (host) { const [r] = await tx.select().from(colleges).where(eq(colleges.siteHost, host)); if (r) return r }
  const name = c.name?.trim()
  if (name) { const [r] = await tx.select().from(colleges).where(sql`lower(${colleges.name}) = lower(${name})`); if (r) return r }
  return null
}

/** Makes the stored lead a Lead of `branchId`, or notes why it cannot be one (the college lead is kept either way). */
async function placeIn(tx: Tx, lead: LeadRow, branchId: string, by: NonNullable<LeadRow['matchedBy']>, byUser: string | null, quiet = false) {
  let placed: Awaited<ReturnType<typeof placeWebEnquiry>> | null = null
  let problem: string | null = isMobile(lead.phone) ? null : NO_MOBILE
  if (!problem) {
    try {
      placed = await tx.transaction((sp) => placeWebEnquiry(sp as Tx, branchId, {
        name: lead.name, phone: lead.phone!, email: lead.email, course: lead.course, location: lead.location,
        message: [lead.department && `Department: ${lead.department}`, lead.yearOfStudy && `Year: ${lead.yearOfStudy}`, lead.quizTotal != null && `Quiz: ${lead.quizScore} / ${lead.quizTotal}${lead.quizPassed ? ' (passed)' : ''}`, lead.message].filter(Boolean).join('\n') || null,
        sourceUrl: lead.sourceUrl, siteHost: lead.siteHost ?? lead.collegeName ?? 'College', college: { name: lead.collegeName }, submittedAt: lead.createdAt,
      }, byUser, quiet))
    } catch (e) {
      log.error('collegelead.place_failed', { id: lead.id, error: e })
      problem = 'It could not be made a lead (a server error). Head office can send it again.'
    }
  }
  await tx.update(collegeLeads).set({ branchId, matchedBy: by, enquiryId: placed?.enquiryId ?? null, placedBy: byUser, placedAt: new Date(), problem }).where(eq(collegeLeads.id, lead.id))
  return { placed, problem }
}

export type NewLead = {
  source: CollegeLeadSource; name: string; phone?: string | null; email?: string | null; course?: string | null; department?: string | null; yearOfStudy?: string | null; location?: string | null; message?: string | null
  college?: CollegeRow | null; collegeName?: string | null; eventId?: string | null; participantId?: string | null; quizScore?: number | null; quizTotal?: number | null; quizPassed?: boolean | null
}

/** Stores a college lead and places it when its branch can be told. */
export async function ingestCollegeLead(tx: Tx, n: NewLead, opts: { branchId?: string | null; by?: NonNullable<LeadRow['matchedBy']>; byUser?: string | null; quiet?: boolean } = {}) {
  const host = n.college?.siteHost ?? null
  const [lead] = await tx.insert(collegeLeads).values({
    source: n.source, name: n.name, phone: n.phone ?? null, phoneNorm: n.phone ? normalizePhone(n.phone) : null, email: n.email?.toLowerCase() ?? null, course: n.course ?? null, department: n.department ?? null,
    yearOfStudy: n.yearOfStudy ?? null, location: n.location ?? n.college?.city ?? null, message: n.message ?? null, collegeId: n.college?.id ?? null, collegeName: n.college?.name ?? n.collegeName ?? null, siteHost: host, sourceUrl: siteLink(host),
    eventId: n.eventId ?? null, participantId: n.participantId ?? null, quizScore: n.quizScore ?? null, quizTotal: n.quizTotal ?? null, quizPassed: n.quizPassed ?? null,
    branchId: opts.branchId ?? null, createdBy: opts.byUser ?? null,
  }).onConflictDoNothing().returning()
  if (!lead) return { status: 'duplicate' as const }
  const match = opts.branchId ? { branchId: opts.branchId, by: opts.by ?? 'manual' as const }
    : n.college?.branchId ? { branchId: n.college.branchId, by: 'college' as const }
    : await matchBranch(tx, host ?? '', lead.location)
  if (!match) return { status: 'waiting' as const, id: lead.id }
  const { placed, problem } = await placeIn(tx, lead, match.branchId, match.by, opts.byUser ?? null, !!opts.quiet)
  return { status: placed ? (placed.existing ? 'added_to_existing' as const : 'placed' as const) : problem === NO_MOBILE ? 'invalid_phone' as const : 'not_placed' as const, id: lead.id, branchId: match.branchId }
}

type EventLike = Pick<typeof events.$inferSelect, 'id' | 'branchId' | 'collegeId' | 'hasQuiz' | 'title'>
type ParticipantLike = Pick<typeof eventParticipants.$inferSelect, 'id' | 'name' | 'email' | 'mobile' | 'organisation' | 'score' | 'total' | 'passed'>

/** Someone who signed up for an event that makes college leads. Never gets in the way of the sign-up itself. */
export async function leadFromParticipant(tx: Tx, e: EventLike, p: ParticipantLike, byUser: string | null = null, quiet = false) {
  try {
    return await tx.transaction(async (sp) => {
      const college = await findCollege(sp as Tx, { id: e.collegeId, name: p.organisation })
      return ingestCollegeLead(sp as Tx, {
        source: e.hasQuiz ? 'quiz' : 'event', name: p.name, phone: p.mobile, email: p.email, college, collegeName: p.organisation, message: `From: ${e.title}`,
        eventId: e.id, participantId: p.id, quizScore: p.score, quizTotal: p.total, quizPassed: p.passed,
      }, { branchId: e.branchId, by: 'event', byUser, quiet })
    })
  } catch (err) {
    log.error('collegelead.from_participant_failed', { participant: p.id, error: err })
    return { status: 'not_placed' as const }
  }
}

/** Those who signed up before the event was set to make college leads. Nobody is messaged. Returns how many came in. */
export async function collegeLeadsFromEvent(tx: Tx, actor: Actor, rawId: string) {
  assertCan(actor, 'create', 'collegelead')
  const id = uuid.parse(rawId)
  const [e] = await tx.select().from(events).where(eq(events.id, id))
  if (!e) throw new Error('That event no longer exists')
  const rows = (await tx.execute<{ id: string }>(sql`select p.id from event_participants p where p.event_id = ${id} and not exists (select 1 from college_leads l where l.participant_id = p.id) order by p.created_at`)).rows
  let added = 0
  for (const { id: pid } of rows) {
    const [p] = await tx.select().from(eventParticipants).where(eq(eventParticipants.id, pid))
    const r = await leadFromParticipant(tx, e, p, actor.userId, true)
    if (r.status !== 'duplicate' && 'id' in r) added++
  }
  await tx.update(events).set({ collegeLeads: true, updatedAt: new Date() }).where(eq(events.id, id))
  await tx.insert(auditLogs).values({ userId: actor.userId, branchId: e.branchId, action: 'create', entity: 'college_lead', entityId: id, after: { fromEvent: e.title, added } as never })
  return { added }
}

export type CollegeLeadRow = {
  id: string; source: CollegeLeadSource; collegeId: string | null; collegeName: string | null; siteHost: string | null; sourceUrl: string | null; name: string; phone: string | null; email: string | null; course: string | null; department: string | null; yearOfStudy: string | null; location: string | null; message: string | null
  eventId: string | null; eventTitle: string | null; quizScore: number | null; quizTotal: number | null; quizPassed: boolean | null; createdAt: string; branchId: string | null; branchName: string | null; matchedBy: string | null; enquiryId: string | null; enquiryNo: string | null; problem: string | null
}
export type CollegeSite = { id: string; name: string; siteHost: string | null; website: string | null; city: string | null; branchId: string | null; branchName: string | null; total: number; waiting: number; quiz: number; editable: boolean }

/** College leads, newest first (head office: all; a branch: its own, by the database). */
export async function listCollegeLeads(tx: Tx, actor: Actor, o: { college?: string; source?: string; quiz?: string; state?: string; q?: string; limit?: number; offset?: number; max?: number } = {}) {
  assertCan(actor, 'read', 'collegelead')
  const q = o.q?.trim()
  const like = q ? `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%` : null
  const digits = q ? q.replace(/\D/g, '') : ''
  const college = o.college && uuid.safeParse(o.college).success ? o.college : null
  const source = o.source && o.source in LEAD_SOURCES ? o.source : null
  const where = sql`
    (${college}::uuid is null or l.college_id = ${college}::uuid) and (${source}::text is null or l.source = ${source})
    and (${o.quiz ?? ''} = '' or (${o.quiz ?? ''} = 'passed' and l.quiz_passed) or (${o.quiz ?? ''} = 'failed' and l.quiz_passed = false) or (${o.quiz ?? ''} = 'taken' and l.quiz_total is not null))
    and (${o.state ?? ''} = '' or (${o.state ?? ''} = 'waiting' and l.branch_id is null) or (${o.state ?? ''} = 'placed' and l.enquiry_id is not null) or (${o.state ?? ''} = 'problem' and l.problem is not null))
    and (${like}::text is null or l.name ilike ${like} or l.email ilike ${like} or l.college_name ilike ${like} or l.site_host ilike ${like} or (${digits.length >= 4} and l.phone_norm like ${`%${digits}%`}))`
  const rows = (await tx.execute<Record<string, never>>(sql`
    select l.*, b.name as branch_name, e.enquiry_no, ev.title as event_title
    from college_leads l left join branches b on b.id = l.branch_id left join enquiries e on e.id = l.enquiry_id left join events ev on ev.id = l.event_id
    where ${where} order by l.created_at desc limit ${Math.min(o.limit ?? 50, o.max ?? 200)} offset ${o.offset ?? 0}`)).rows
  const [{ n }] = (await tx.execute<{ n: number }>(sql`select count(*)::int as n from college_leads l where ${where}`)).rows
  const allSites = can(actor, 'assign', 'collegelead')
  const sites = (await tx.execute<{ id: string; name: string; site_host: string | null; website: string | null; city: string | null; branch_id: string | null; branch_name: string | null; total: number; waiting: number; quiz: number }>(sql`
    select c.id, c.name, c.site_host, c.website, c.city, c.branch_id, b.name as branch_name,
      (select count(*)::int from college_leads l where l.college_id = c.id) as total,
      (select count(*)::int from college_leads l where l.college_id = c.id and l.branch_id is null) as waiting,
      (select count(*)::int from college_leads l where l.college_id = c.id and l.quiz_total is not null) as quiz
    from colleges c left join branches b on b.id = c.branch_id where c.status <> 'blocked' order by lower(c.name)`)).rows
  return {
    total: n,
    rows: rows.map((r): CollegeLeadRow => ({
      id: r.id, source: r.source, collegeId: r.college_id, collegeName: r.college_name, siteHost: r.site_host, sourceUrl: r.source_url, name: r.name, phone: r.phone, email: r.email, course: r.course, department: r.department, yearOfStudy: r.year_of_study, location: r.location, message: r.message,
      eventId: r.event_id, eventTitle: r.event_title, quizScore: r.quiz_score, quizTotal: r.quiz_total, quizPassed: r.quiz_passed, createdAt: new Date(r.created_at).toISOString(), branchId: r.branch_id, branchName: r.branch_name, matchedBy: r.matched_by, enquiryId: r.enquiry_id, enquiryNo: r.enquiry_no, problem: r.problem,
    })),
    sites: sites.filter((s) => allSites || s.branch_id === actor.branchId || s.total > 0).map((s): CollegeSite => ({
      id: s.id, name: s.name, siteHost: s.site_host, website: s.website, city: s.city, branchId: s.branch_id, branchName: s.branch_name, total: s.total, waiting: s.waiting, quiz: s.quiz,
      editable: can(actor, 'update', 'collegelead') && (allSites || s.branch_id === actor.branchId),
    })),
  }
}

const siteInput = z.object({
  name: z.string().trim().min(2, 'Write the college’s name').max(200),
  website: z.preprocess((v) => (v == null ? '' : String(v).trim()), z.string().max(500)).refine((v) => !v || !!siteHostOf(v), 'Enter the website, like abccollege.edu.in'),
  city: text(100), state: text(100),
  branchId: z.preprocess((v) => v || null, uuid.nullable()).optional(),
})
export type SiteInput = z.input<typeof siteInput>

/**
 * Adds a college site, or changes one. Its leads then show it, here and on Leads; leads that named this college before it
 * was added join it; and once it has a branch, its waiting leads go there.
 */
export async function saveCollegeSite(tx: Tx, actor: Actor, id: string | null, raw: SiteInput) {
  const v = siteInput.parse(raw)
  const allSites = can(actor, 'assign', 'collegelead')
  const host = siteHostOf(v.website)
  const branchId = allSites ? v.branchId ?? null : actor.branchId ?? null
  if (branchId) {
    const [b] = await tx.select({ id: branches.id }).from(branches).where(and(eq(branches.id, branchId), eq(branches.isActive, true)))
    if (!b) throw new Error('Choose an active branch')
  }
  let collegeId = id
  if (host) {
    const [taken] = await tx.select({ id: colleges.id, name: colleges.name }).from(colleges).where(eq(colleges.siteHost, host))
    if (taken && taken.id !== id) throw new Error(`${host} is already the site of ${taken.name}`)
  }
  const [named] = await tx.select({ id: colleges.id }).from(colleges).where(sql`lower(${colleges.name}) = lower(${v.name})`)
  if (named && named.id !== id) throw new Error('A college with this name is already on the list: change that one')
  if (id) {
    assertCan(actor, 'update', 'collegelead')
    const [cur] = await tx.select().from(colleges).where(eq(colleges.id, uuid.parse(id)))
    if (!cur) throw new Error('College not found')
    if (!allSites && cur.branchId !== actor.branchId) throw new Error('Only head office can change this college')
    await tx.update(colleges).set({ name: v.name, website: host ? siteLink(host) : null, siteHost: host, city: v.city ?? null, state: v.state ?? null, branchId: allSites ? branchId : cur.branchId, updatedAt: new Date() }).where(eq(colleges.id, id))
  } else {
    assertCan(actor, 'create', 'collegelead')
    const [row] = await tx.insert(colleges).values({ name: v.name, website: host ? siteLink(host) : null, siteHost: host, city: v.city ?? null, state: v.state ?? null, branchId, status: 'verified', createdBy: actor.userId }).returning({ id: colleges.id })
    collegeId = row.id
  }
  const [c] = await tx.select().from(colleges).where(eq(colleges.id, collegeId!))
  // leads that named it, and every lead of it, show the site; so do their Leads
  await tx.update(collegeLeads).set({ collegeId: c.id, collegeName: c.name, siteHost: c.siteHost, sourceUrl: siteLink(c.siteHost) }).where(sql`${collegeLeads.collegeId} = ${c.id} or (${collegeLeads.collegeId} is null and lower(${collegeLeads.collegeName}) = lower(${c.name}))`)
  await tx.execute(sql`update enquiries e set source_url = ${siteLink(c.siteHost)}, college_name = ${c.name} from college_leads l where l.enquiry_id = e.id and l.college_id = ${c.id}`)
  let claimed = 0
  if (c.branchId) {
    for (const lead of await tx.select().from(collegeLeads).where(and(eq(collegeLeads.collegeId, c.id), sql`${collegeLeads.branchId} is null`))) {
      await placeIn(tx, lead, c.branchId, 'college', actor.userId, true)
      claimed++
    }
  }
  await tx.insert(auditLogs).values({ userId: actor.userId, branchId: c.branchId, action: id ? 'update' : 'create', entity: 'college', entityId: c.id, after: { name: c.name, site: c.siteHost, branchId: c.branchId } as never })
  return { id: c.id, claimed }
}

const leadInput = z.object({
  name: z.preprocess((v) => String(v ?? '').trim(), z.string().min(2, 'Write the name').max(200)),
  phone: text(40), email: text(200), course: text(200), department: text(150), yearOfStudy: text(60), location: text(200), message: text(2000),
  collegeId: z.preprocess((v) => v || null, uuid.nullable()).optional(),
  collegeName: text(200),
  branchId: z.preprocess((v) => v || null, uuid.nullable()).optional(),
}).refine((v) => !!v.collegeId || !!v.collegeName, { message: 'Choose the college or write its name', path: ['collegeId'] })
export type CollegeLeadInput = z.input<typeof leadInput>

/** A college lead added by hand: in the branch being worked in (head office may pick one, or let it find its branch). */
export async function addCollegeLead(tx: Tx, actor: Actor, raw: CollegeLeadInput) {
  assertCan(actor, 'create', 'collegelead')
  const v = leadInput.parse(raw)
  const phoneNorm = v.phone ? normalizePhone(v.phone) : null
  const college = await findCollege(tx, { id: v.collegeId, name: v.collegeName })
  if (phoneNorm) {
    const [dup] = (await tx.execute<{ id: string }>(sql`select id from college_leads where phone_norm = ${phoneNorm} and (college_id = ${college?.id ?? null}::uuid or lower(college_name) = lower(${college?.name ?? v.collegeName ?? ''})) limit 1`)).rows
    if (dup) throw new Error('This number is already a college lead of this college')
  }
  const branchId = can(actor, 'assign', 'collegelead') ? v.branchId ?? actor.branchId ?? null : actor.branchId ?? null
  const res = await ingestCollegeLead(tx, { source: 'manual', name: v.name, phone: v.phone, email: v.email, course: v.course, department: v.department, yearOfStudy: v.yearOfStudy, location: v.location, message: v.message, college, collegeName: v.collegeName }, { branchId, by: 'manual', byUser: actor.userId })
  await tx.insert(auditLogs).values({ userId: actor.userId, branchId, action: 'create', entity: 'college_lead', entityId: 'id' in res ? res.id : null, after: { name: v.name, college: college?.name ?? v.collegeName } as never })
  return res
}

/** Head office sends a college lead to a branch, where it becomes a Lead. */
export async function assignCollegeLead(tx: Tx, actor: Actor, raw: { id: string; branchId: string }) {
  assertCan(actor, 'assign', 'collegelead')
  const { id, branchId } = z.object({ id: uuid, branchId: z.string().uuid('Choose a branch') }).parse(raw)
  const [lead] = await tx.select().from(collegeLeads).where(eq(collegeLeads.id, id)).for('update')
  if (!lead) throw new Error('College lead not found')
  if (lead.enquiryId) throw new Error('This college lead is already a lead in a branch')
  const [branch] = await tx.select({ id: branches.id }).from(branches).where(and(eq(branches.id, branchId), eq(branches.isActive, true)))
  if (!branch) throw new Error('Branch not found')
  if (!isMobile(lead.phone)) throw new Error('This lead has no valid mobile number, so it cannot be made a lead. Contact them from the details shown.')
  // made in the branch it goes to (not always the sender's): whoever holds "Hand out" reaches it for this step
  const { placed, problem } = await withBranchReach(tx, () => placeIn(tx, lead, branchId, 'manual', actor.userId))
  await withBranchReach(tx, () => tx.insert(auditLogs).values({ userId: actor.userId, branchId, action: 'assign', entity: 'college_lead', entityId: id, after: { branchId, enquiryId: placed?.enquiryId ?? null, problem } as never }))
  return { placed: !!placed, existing: !!placed?.existing, problem }
}

const editInput = z.object({ id: uuid, name: z.preprocess((v) => String(v ?? '').trim(), z.string().min(2, 'Write the name').max(200)), phone: text(40), email: text(200), course: text(200), department: text(150), yearOfStudy: text(60), location: text(200) })

/** Corrects a college lead as it arrived. When it is already a Lead, that Lead is not touched: edit it there. */
export async function editCollegeLead(tx: Tx, actor: Actor, raw: z.input<typeof editInput>) {
  assertCan(actor, 'update', 'collegelead')
  const v = editInput.parse(raw)
  const [lead] = await tx.select().from(collegeLeads).where(eq(collegeLeads.id, v.id)).for('update')
  if (!lead) throw new Error('College lead not found')
  const after = { name: v.name, phone: v.phone ?? null, phoneNorm: v.phone ? normalizePhone(v.phone) : null, email: v.email?.toLowerCase() ?? null, course: v.course ?? null, department: v.department ?? null, yearOfStudy: v.yearOfStudy ?? null, location: v.location ?? null }
  await tx.update(collegeLeads).set({ ...after, problem: lead.problem === NO_MOBILE && isMobile(after.phone) ? null : lead.problem }).where(eq(collegeLeads.id, v.id))
  await tx.insert(auditLogs).values({ userId: actor.userId, branchId: lead.branchId, action: 'update', entity: 'college_lead', entityId: v.id, before: { name: lead.name, phone: lead.phone, email: lead.email } as never, after: { name: after.name, phone: after.phone, email: after.email } as never })
  return { isLead: !!lead.enquiryId }
}

/** Removes a college lead that is spam or a duplicate, only while it is not a Lead. */
export async function deleteCollegeLead(tx: Tx, actor: Actor, rawId: string) {
  assertCan(actor, 'delete', 'collegelead')
  const id = uuid.parse(rawId)
  const [lead] = await tx.select().from(collegeLeads).where(eq(collegeLeads.id, id)).for('update')
  if (!lead) throw new Error('College lead not found')
  if (lead.enquiryId) throw new Error('It is already a lead in a branch. Close or delete the lead there instead.')
  await tx.delete(collegeLeads).where(eq(collegeLeads.id, id))
  await tx.insert(auditLogs).values({ userId: actor.userId, branchId: lead.branchId, action: 'delete', entity: 'college_lead', entityId: id, before: { name: lead.name, phone: lead.phone, college: lead.collegeName } as never })
}
