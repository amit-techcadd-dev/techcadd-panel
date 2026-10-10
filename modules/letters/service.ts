// Internship letters: interns, their selection letter and their completion certificate, made from templates.
//   add intern (= selection letter requested) -> manager issues the selection letter (text frozen)
//   -> completion requested (with what they did) -> manager issues the completion certificate (text frozen)
// Who may do what follows the certificate permissions: create = request, approve = issue. Templates: head office.
import { eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import { audit } from '@/lib/audit'
import { assertCan } from '@/lib/auth/permissions'
import { branches, internships, letterTemplates } from '@/lib/db/schema'
import type { Actor, Tx } from '@/lib/db/withTenant'
import { durationWords, fill, longDate, monthYear } from '@/lib/letters/render'
import { STANDARD, type LetterKind } from '@/lib/letters/standard'

export const COMPANY = 'techcadd Computer Education (OPC) Private Ltd.'
export const HR_PHONE = '98881-22291'
export const HR_EMAIL = 'hrmtechcadd@gmail.com'

const KINDS = ['internship_offer', 'internship_completion'] as const
const kindOf = (k: string): LetterKind => { if (!KINDS.includes(k as LetterKind)) throw new Error('Unknown letter'); return k as LetterKind }

// ---- templates

export async function getTemplate(tx: Tx, kind: LetterKind) {
  const [row] = await tx.select().from(letterTemplates).where(eq(letterTemplates.kind, kind))
  return { kind, body: row?.body ?? STANDARD[kind], edited: !!row, updatedAt: row?.updatedAt?.toISOString() ?? null }
}

export async function saveTemplate(tx: Tx, actor: Actor, rawKind: string, body: string) {
  assertCan(actor, 'update', 'setting')
  const kind = kindOf(rawKind)
  const text = body.replace(/\r\n?/g, '\n').trim()
  if (text.length < 20) throw new Error('The letter is too short')
  if (text.length > 30000) throw new Error('The letter is too long')
  const unknown = [...text.matchAll(/\{\{\s*([A-Za-z_]+)\s*\}\}/g)].map((m) => m[1]).filter((k) => !VAR_KEYS.has(k))
  if (unknown.length) throw new Error(`Unknown variable${unknown.length > 1 ? 's' : ''}: ${[...new Set(unknown)].map((k) => `{{${k}}}`).join(', ')}`)
  await tx.insert(letterTemplates).values({ kind, body: text, updatedBy: actor.userId, updatedAt: new Date() })
    .onConflictDoUpdate({ target: letterTemplates.kind, set: { body: text, updatedBy: actor.userId, updatedAt: new Date() } })
  await audit(tx, actor, { action: 'update', entity: 'letter_template', entityId: kind })
}

export async function resetTemplate(tx: Tx, actor: Actor, rawKind: string) {
  assertCan(actor, 'update', 'setting')
  const kind = kindOf(rawKind)
  await tx.delete(letterTemplates).where(eq(letterTemplates.kind, kind))
  await audit(tx, actor, { action: 'reset', entity: 'letter_template', entityId: kind })
}

// ---- interns

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a date')
const optDate = z.preprocess((v) => (v === '' ? null : v), date.nullable().optional())
const optText = (max: number) => z.preprocess((v) => (v == null ? null : String(v).trim() || null), z.string().max(max).nullable()).optional()
export const internInput = z.object({
  name: z.preprocess((v) => String(v ?? '').trim(), z.string().min(2, 'Name is required').max(120)),
  gender: z.enum(['male', 'female', 'other']).nullable().optional(),
  phone: optText(30), email: optText(200), address: optText(400),
  designation: z.preprocess((v) => String(v ?? '').trim(), z.string().min(2, 'Designation is required').max(120)),
  domain: optText(300),
  trainingFrom: optDate, trainingTo: optDate, trainingLocation: optText(120),
  fromDate: date, toDate: date,
  stipend: z.number().int().min(0).max(100000000).nullable().optional(), // paise a month
  workLocation: optText(160), workingHours: optText(80), workMode: optText(300),
  responsibilities: optText(8000), skills: optText(600), project: optText(3000),
  registrationId: z.string().uuid().nullable().optional(),
}).refine((v) => v.toDate >= v.fromDate, { message: 'The internship cannot end before it starts' })
  .refine((v) => !v.trainingFrom || !v.trainingTo || v.trainingTo >= v.trainingFrom, { message: 'The training cannot end before it starts' })
/** An intern's details as the form sends them (empty strings are fine; they are cleaned on save). */
export type InternInput = {
  name: string; gender?: 'male' | 'female' | 'other' | null; phone?: string | null; email?: string | null; address?: string | null
  designation: string; domain?: string | null; trainingFrom?: string | null; trainingTo?: string | null; trainingLocation?: string | null
  fromDate: string; toDate: string; stipend?: number | null; workLocation?: string | null; workingHours?: string | null; workMode?: string | null
  responsibilities?: string | null; skills?: string | null; project?: string | null; registrationId?: string | null
}

const pronouns = (g: string | null) => (g === 'male' ? ['he', 'his', 'him'] : g === 'female' ? ['she', 'her', 'her'] : ['they', 'their', 'them'])
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const rupees = (paise: number | null) => (paise == null ? '' : '₹' + (paise / 100).toLocaleString('en-IN'))

type InternRow = typeof internships.$inferSelect
/** The values every {{variable}} takes for one intern. */
export function variablesFor(i: InternRow, branchName: string, letterDate: string): Record<string, string> {
  const [he, his, him] = pronouns(i.gender)
  return {
    name: i.name, first_name: i.name.split(/\s+/)[0], salutation: i.gender === 'male' ? 'Mr.' : i.gender === 'female' ? 'Ms.' : '',
    address: i.address ?? '', phone: i.phone ?? '', email: i.email ?? '', designation: i.designation, domain: i.domain ?? '',
    training_from: longDate(i.trainingFrom), training_to: longDate(i.trainingTo), training_location: i.trainingLocation ?? '',
    from_date: longDate(i.fromDate), to_date: longDate(i.toDate), from_month: monthYear(i.fromDate), to_month: monthYear(i.toDate),
    duration: durationWords(i.fromDate, i.toDate), Duration: cap(durationWords(i.fromDate, i.toDate)), stipend: rupees(i.stipend), work_location: i.workLocation ?? '', working_hours: i.workingHours ?? '',
    work_mode: i.workMode ?? '', responsibilities: i.responsibilities ?? '', skills: i.skills ?? '', project: i.project ?? '',
    company: COMPANY, branch: branchName, contact_phone: HR_PHONE, contact_email: HR_EMAIL, ref_no: i.refNo, date: longDate(letterDate),
    he, He: cap(he), his, His: cap(his), him,
  }
}
export const VAR_KEYS = new Set(['name', 'first_name', 'salutation', 'address', 'phone', 'email', 'designation', 'domain', 'training_from', 'training_to', 'training_location', 'from_date', 'to_date', 'from_month', 'to_month', 'duration', 'Duration', 'stipend', 'work_location', 'working_hours', 'work_mode', 'responsibilities', 'skills', 'project', 'company', 'branch', 'contact_phone', 'contact_email', 'ref_no', 'date', 'he', 'He', 'his', 'His', 'him'])

async function nextRef(tx: Tx, branchId: string) {
  const [b] = await tx.select({ code: branches.code }).from(branches).where(eq(branches.id, branchId)).for('update')
  if (!b) throw new Error('Branch not found')
  const yy = new Date().getFullYear().toString().slice(2)
  const prefix = `INT-${b.code}-${yy}-`
  const [r] = (await tx.execute<{ n: number }>(sql`select count(*)::int as n from internships where ref_no like ${prefix + '%'}`)).rows
  return `${prefix}${String(Number(r?.n ?? 0) + 1).padStart(4, '0')}`
}

/** A new intern; their selection letter is then waiting to be issued. */
export async function createInternship(tx: Tx, actor: Actor, raw: InternInput) {
  assertCan(actor, 'create', 'certificate')
  if (!actor.branchId) throw new Error('Pick the branch (top left) the intern belongs to')
  const v = internInput.parse(raw)
  const [row] = await tx.insert(internships).values({ ...v, gender: v.gender ?? null, branchId: actor.branchId, refNo: await nextRef(tx, actor.branchId), createdBy: actor.userId }).returning()
  await audit(tx, actor, { action: 'create', entity: 'internship', entityId: row.id, after: { name: row.name, refNo: row.refNo } })
  return row
}

/** Corrects an intern's details; an issued letter keeps its frozen text. */
export async function updateInternship(tx: Tx, actor: Actor, id: string, raw: InternInput) {
  assertCan(actor, 'create', 'certificate')
  const v = internInput.parse(raw)
  const [cur] = await tx.select().from(internships).where(eq(internships.id, id)).for('update')
  if (!cur) throw new Error('Intern not found')
  if (cur.status === 'completed' || cur.status === 'cancelled') throw new Error(`This internship is ${cur.status}`)
  await tx.update(internships).set({ ...v, gender: v.gender ?? null }).where(eq(internships.id, id))
  await audit(tx, actor, { action: 'update', entity: 'internship', entityId: id })
}

async function render(tx: Tx, i: InternRow, kind: LetterKind) {
  const [b] = await tx.select({ name: branches.name }).from(branches).where(eq(branches.id, i.branchId))
  const t = await getTemplate(tx, kind)
  return fill(t.body, variablesFor(i, `techcadd ${b?.name ?? ''}`.trim(), new Date().toISOString().slice(0, 10)))
}

const lock = async (tx: Tx, id: string) => {
  const [i] = await tx.select().from(internships).where(eq(internships.id, id)).for('update')
  if (!i) throw new Error('Intern not found')
  return i
}

/** Issues the selection letter: its text is made from the template now and kept as it is. */
export async function issueOffer(tx: Tx, actor: Actor, id: string) {
  assertCan(actor, 'approve', 'certificate')
  const i = await lock(tx, id)
  if (i.status !== 'offer_requested') throw new Error('The selection letter is already issued')
  const text = await render(tx, i, 'internship_offer')
  if (text.includes('⟦')) throw new Error(`Fill in the missing details first: ${[...new Set([...text.matchAll(/⟦([A-Za-z_]+)⟧/g)].map((m) => m[1]))].join(', ')}`)
  await tx.update(internships).set({ status: 'offer_issued', offerIssuedBy: actor.userId, offerIssuedAt: new Date(), offerText: text }).where(eq(internships.id, id))
  await audit(tx, actor, { action: 'issue_offer', entity: 'internship', entityId: id })
}

/** Asks for the completion certificate, with what the intern worked on and achieved. */
export async function requestCompletion(tx: Tx, actor: Actor, id: string, work: { domain?: string | null; skills?: string | null; project?: string | null }) {
  assertCan(actor, 'create', 'certificate')
  const i = await lock(tx, id)
  if (i.status !== 'offer_issued') throw new Error(i.status === 'offer_requested' ? 'Issue the selection letter first' : 'The completion certificate is already requested')
  const w = z.object({ domain: optText(300), skills: optText(600), project: optText(3000) }).parse(work)
  await tx.update(internships).set({ ...w, status: 'completion_requested', completionRequestedBy: actor.userId, completionRequestedAt: new Date() }).where(eq(internships.id, id))
  await audit(tx, actor, { action: 'request_completion', entity: 'internship', entityId: id })
}

/** Issues the completion certificate (text frozen). */
export async function issueCompletion(tx: Tx, actor: Actor, id: string) {
  assertCan(actor, 'approve', 'certificate')
  const i = await lock(tx, id)
  if (i.status !== 'completion_requested') throw new Error(i.status === 'completed' ? 'Already issued' : 'Request the completion certificate first')
  const text = await render(tx, i, 'internship_completion')
  if (text.includes('⟦')) throw new Error(`Fill in the missing details first: ${[...new Set([...text.matchAll(/⟦([A-Za-z_]+)⟧/g)].map((m) => m[1]))].join(', ')}`)
  await tx.update(internships).set({ status: 'completed', completedBy: actor.userId, completedAt: new Date(), completionText: text }).where(eq(internships.id, id))
  await audit(tx, actor, { action: 'issue_completion', entity: 'internship', entityId: id })
}

export async function cancelInternship(tx: Tx, actor: Actor, id: string, reason: string) {
  assertCan(actor, 'approve', 'certificate')
  if (!reason.trim()) throw new Error('A reason is required')
  const i = await lock(tx, id)
  if (i.status === 'completed') throw new Error('A completed internship cannot be cancelled')
  await tx.update(internships).set({ status: 'cancelled', cancelReason: reason.trim() }).where(eq(internships.id, id))
  await audit(tx, actor, { action: 'cancel', entity: 'internship', entityId: id, after: { reason } })
}

// ---- lists and letters

export type InternListRow = {
  id: string; refNo: string; name: string; phone: string | null; designation: string; branch: string
  fromDate: string; toDate: string; daysLeft: number; status: string; stipend: number | null
  offerIssuedAt: string | null; completionRequestedAt: string | null; completedAt: string | null; cancelReason: string | null
  input: InternInput // to edit the details
}

export async function listInternships(tx: Tx, actor: Actor, q: { tab: string; q?: string; today: string; branchId: string | null }) {
  assertCan(actor, 'read', 'certificate')
  const conds = [sql`(${q.branchId}::uuid is null or i.branch_id = ${q.branchId}::uuid)`]
  const term = q.q?.trim()
  if (term) { const like = `%${term.replace(/[%_\\]/g, (c) => `\\${c}`)}%`; conds.push(sql`(i.name ilike ${like} or i.phone ilike ${like} or i.ref_no ilike ${like} or i.designation ilike ${like})`) }
  const where = sql.join(conds, sql` and `)
  const tabSql: Record<string, ReturnType<typeof sql>> = {
    offer: sql`i.status = 'offer_requested'`,
    active: sql`i.status = 'offer_issued'`,
    ending: sql`i.status = 'offer_issued' and i.to_date < (date_trunc('month', ${q.today}::date) + interval '2 months')`,
    requested: sql`i.status = 'completion_requested'`,
    completed: sql`i.status = 'completed'`,
    cancelled: sql`i.status = 'cancelled'`,
    all: sql`true`,
  }
  const tab = tabSql[q.tab] ? q.tab : 'all'
  const rows = (await tx.execute<Record<string, unknown>>(sql`
    select i.*, b.name as branch_name, (i.to_date - ${q.today}::date) as days_left
    from internships i join branches b on b.id = i.branch_id where ${where} and ${tabSql[tab]}
    order by case i.status when 'offer_requested' then 0 when 'completion_requested' then 1 when 'offer_issued' then 2 else 3 end, i.to_date asc
    limit 300`)).rows
  const [c] = (await tx.execute<Record<string, number>>(sql`
    select ${sql.join(Object.entries(tabSql).map(([k, s]) => sql`count(*) filter (where ${s})::int as ${sql.raw(k)}`), sql`, `)}
    from internships i where ${where}`)).rows
  const d = (v: unknown) => (v == null ? null : String(v).slice(0, 10))
  const ts = (v: unknown) => (v == null ? null : new Date(v as string).toISOString())
  return {
    tab,
    counts: Object.fromEntries(Object.keys(tabSql).map((k) => [k, Number(c?.[k] ?? 0)])) as Record<string, number>,
    rows: rows.map((r): InternListRow => ({
      id: String(r.id), refNo: String(r.ref_no), name: String(r.name), phone: (r.phone as string) ?? null, designation: String(r.designation), branch: String(r.branch_name),
      fromDate: d(r.from_date)!, toDate: d(r.to_date)!, daysLeft: Number(r.days_left), status: String(r.status), stipend: r.stipend == null ? null : Number(r.stipend),
      offerIssuedAt: ts(r.offer_issued_at), completionRequestedAt: ts(r.completion_requested_at), completedAt: ts(r.completed_at), cancelReason: (r.cancel_reason as string) ?? null,
      input: {
        name: String(r.name), gender: (r.gender as 'male' | 'female' | 'other') ?? null, phone: r.phone as string, email: r.email as string, address: r.address as string,
        designation: String(r.designation), domain: r.domain as string, trainingFrom: d(r.training_from), trainingTo: d(r.training_to), trainingLocation: r.training_location as string,
        fromDate: d(r.from_date)!, toDate: d(r.to_date)!, stipend: r.stipend == null ? null : Number(r.stipend), workLocation: r.work_location as string, workingHours: r.working_hours as string,
        workMode: r.work_mode as string, responsibilities: r.responsibilities as string, skills: r.skills as string, project: r.project as string,
      },
    })),
  }
}

/** One letter to print: the issued (frozen) text, or a draft from the template while it is not issued yet. */
export async function letterFor(tx: Tx, actor: Actor, id: string, rawKind: string) {
  assertCan(actor, 'read', 'certificate')
  const kind = kindOf(rawKind)
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  const [i] = await tx.select().from(internships).where(eq(internships.id, id))
  if (!i) return null
  const issued = kind === 'internship_offer' ? i.offerText : i.completionText
  const issuedAt = kind === 'internship_offer' ? i.offerIssuedAt : i.completedAt
  return { kind, refNo: i.refNo, name: i.name, text: issued ?? (await render(tx, i, kind)), draft: !issued, issuedAt: issuedAt?.toISOString() ?? null, cancelled: i.status === 'cancelled' }
}
