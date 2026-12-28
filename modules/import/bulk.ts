// Bulk Upload: the sample sheet for the columns someone picked, and uploading a filled-in sheet. Every row goes through
// the SAME services as the screens (numbers, phone de-duplication, fee rules, RLS), quietly: nothing is sent to the
// people uploaded and no webhooks fire. Each row runs in its own savepoint, so a bad row is reported with its line and
// reason and the rest carry on. "Check" runs everything and then rolls it all back; "Import" keeps it.
import { isValidPhone, normalizePhone } from '@/modules/people/phone'
import { and, eq, sql } from 'drizzle-orm'
import { moveLoginEmail } from '@/modules/users/login-email'
import { can, type Action, type Resource } from '@/lib/auth/permissions'
import { batches, batchMembers, calls, courses, departments, enquiries, persons, registrationEvents, registrations, users } from '@/lib/db/schema'
import type { Actor, Tx } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'
import { ADMISSION_STATUSES, CALL_STATUSES, headerKey, KINDS, LEAD_STATUSES, MAX_FOLLOW_UPS, sampleColumns, type Kind, type ListName } from '@/lib/import/bulk-spec'
import type { SampleBook } from '@/lib/import/workbook'
import { createEnquiry, followUpCall, followUpLead, logCall, transitionEnquiry } from '@/modules/enquiries/service'
import { createExpense } from '@/modules/expenses/service'
import { applyDiscount, postOpeningBalance, recordPayment } from '@/modules/fees/service'
import { createCourse } from '@/modules/catalog/service'
import { createCategory } from '@/modules/catalog/categories'
import { createUser } from '@/modules/users/service'
import { addBatchMember, createBatch, createSession, markAttendance } from '@/modules/academics/service'
import { findCollege, ingestCollegeLead } from '@/modules/college-leads/service'
import { ingestWebLead } from '@/modules/web-leads/service'
import { addPartnerLead } from '@/modules/b2b/service'
import { assertTransferBranch, requestTransfer } from '@/modules/registrations/transfer'
import { createRegistration, transitionRegistration } from '@/modules/registrations/service'

export type Reject = { line: number; name: string; reason: string }
export type UploadReport = {
  kind: Kind; checkOnly: boolean; total: number; created: number; skipped: number; rejects: Reject[]
  /** headers in the file that are not columns of this kind (ignored) */ ignored: string[]
  /** follow-ups saved (calls, leads) */ followUps: number
}

/** Whether this person may bulk-upload this kind: its "Bulk upload" tick and what adding one by hand takes. */
export const mayUpload = (actor: Actor, kind: Kind) => {
  const d = KINDS[kind]
  return actor.role !== 'student' && can(actor, 'import', d.area) && d.needs.every(([a, r]) => can(actor, a as Action, r as Resource))
}
export const uploadKinds = (actor: Actor) => (Object.keys(KINDS) as Kind[]).filter((k) => mayUpload(actor, k))

// ---- the lists (drop-downs in the sample, and names -> ids when uploading) ------------------------------------------
type Lists = Record<ListName, { id: string; name: string; extra?: string; pct?: string | null }[]>

async function loadLists(tx: Tx, branchId: string | null): Promise<Lists> {
  const q = async <T extends Record<string, unknown>>(s: ReturnType<typeof sql>) => (await tx.execute<T>(s)).rows
  const lk = (kind: string) => q<{ id: string; name: string }>(sql`select id, value as name from lookups where kind = ${kind} and is_active order by sort_order, value`)
  return {
    Courses: await q<{ id: string; name: string; extra: string }>(sql`select id, title as name, department_id::text as extra from courses where is_active and status = 'approved' order by title`),
    'Course categories': await q<{ id: string; name: string }>(sql`select id, name from departments where is_active and status = 'approved' order by sort_order, name`),
    Sources: await lk('enquiry_source'),
    'Class modes': await lk('class_mode'),
    'Payment modes': await lk('payment_mode'),
    'Not-joined reasons': await lk('not_joined_reason'),
    'Lead categories': await q<{ id: string; name: string }>(sql`select id, name from lead_categories where is_active order by sort_order, name`),
    'Expense categories': await q<{ id: string; name: string }>(sql`select id, name from expense_categories where is_active order by sort_order, name`),
    Staff: await q<{ id: string; name: string; extra: string }>(sql`select id, name, email as extra from users where is_active and deleted_at is null
      and (${branchId}::uuid is null or branch_id = ${branchId}::uuid or id in (select user_id from user_branches where branch_id = ${branchId}::uuid)) order by name`),
    'Call statuses': CALL_STATUSES.map((s) => ({ id: s, name: s })),
    'Lead statuses': LEAD_STATUSES.map((s) => ({ id: s, name: s })),
    'Admission statuses': ADMISSION_STATUSES.map((s) => ({ id: s, name: s })),
    'Yes / No': [{ id: 'yes', name: 'Yes' }, { id: 'no', name: 'No' }],
    Roles: await q<{ id: string; name: string }>(sql`select key as id, name from roles where kind = 'staff' order by name`),
    Trainers: await q<{ id: string; name: string; extra: string }>(sql`select u.id, u.name, u.email as extra from users u where u.is_active and u.deleted_at is null
      and exists (select 1 from user_roles ur join roles ro on ro.key = ur.role where ur.user_id = u.id and 'teaching:read' = any(ro.permissions)) order by u.name`),
    Batches: await q<{ id: string; name: string }>(sql`select id, name from batches where is_active and (${branchId}::uuid is null or branch_id = ${branchId}::uuid) order by name`),
    Genders: ['male', 'female', 'other'].map((g) => ({ id: g, name: g })),
    Branches: await q<{ id: string; name: string; extra: string }>(sql`select id, name, code as extra from branch_options()`),
    // B2B partners (only for whoever sees them: RLS): extra = their login e-mail, pct = their own commission %
    'B2B partners': await q<{ id: string; name: string; extra: string; pct: string | null }>(sql`select id, business_name as name, email as extra, commission_pct::text as pct from b2b_partners where is_active order by business_name`),
    Days: ['Mon-Sat', 'Mon-Fri', 'Sat-Sun', 'Mon, Wed, Fri', 'Tue, Thu, Sat'].map((g) => ({ id: g, name: g })),
  }
}

/** The sample workbook for the chosen columns and number of follow-ups. */
export async function sampleBook(tx: Tx, actor: Actor, kind: Kind, chosen: string[], followUps: number): Promise<SampleBook> {
  if (!mayUpload(actor, kind)) throw new Error('Forbidden: bulk upload')
  const d = KINDS[kind]
  const cols = sampleColumns(kind, chosen, followUps)
  const lists = await loadLists(tx, actor.branchId)
  const used = [...new Set(cols.map((c) => c.field.list).filter(Boolean))] as ListName[]
  return {
    title: `${d.label} — bulk upload`,
    columns: cols.map((c) => ({ label: c.label, required: !!c.field.required && (!c.key.startsWith('fu') || false), list: c.field.list, hint: c.key.startsWith('fu') ? `${c.field.hint}${c.field.required ? ' Needed for each follow-up that is filled in.' : ''}` : c.field.hint, example: c.key.startsWith('fu') && !c.key.startsWith('fu1_') ? '' : c.field.example })),
    lists: Object.fromEntries(used.map((l) => [l, lists[l].map((x) => x.name)])),
    notes: [
      d.about,
      'Fill one row per record on the sheet “Data”, from row 2. The grey row starting with “e.g.” is an example: overwrite it or leave it, it is never uploaded. Red headers (*) are required.',
      'Dates as DD-MM-YYYY (or Excel dates); amounts in rupees (₹ and commas are fine); phone numbers with 10 digits.',
      'Pick names from the drop-downs (sheet “Lists”): they must match the panel exactly, ignoring capitals.',
      d.dedupe,
      'Upload: Bulk Upload → the same kind → choose this file → “Check file” shows every problem with its line; then “Upload”.',
      'Nothing is sent to the people uploaded (no WhatsApp, e-mail or SMS).',
    ],
  }
}

// ---- reading values ---------------------------------------------------------------------------------------------------
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
function toDate(v: string, label: string): string {
  const s = v.trim()
  let y: number, m: number, d: number, x: RegExpMatchArray | null
  if (/^\d{4,5}(\.\d+)?$/.test(s) && Number(s) > 20000 && Number(s) < 80000) { // an Excel date (days since 1899-12-30)
    return new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(s)) * 86400000).toISOString().slice(0, 10)
  }
  if ((x = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) [y, m, d] = [+x[1], +x[2], +x[3]]
  else if ((x = s.match(/^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{2}|\d{4})$/))) [d, m, y] = [+x[1], +x[2], x[3].length === 2 ? 2000 + +x[3] : +x[3]]
  else if ((x = s.match(/^(\d{1,2})[-/ ]([a-z]{3})[a-z]*[-/ ,]+(\d{2}|\d{4})$/i)) && MONTHS.includes(x[2].toLowerCase())) [d, m, y] = [+x[1], MONTHS.indexOf(x[2].toLowerCase()) + 1, x[3].length === 2 ? 2000 + +x[3] : +x[3]]
  else throw new Error(`${label}: “${v}” is not a date (write DD-MM-YYYY)`)
  const dt = new Date(Date.UTC(y, m - 1, d))
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) throw new Error(`${label}: “${v}” is not a real date`)
  return dt.toISOString().slice(0, 10)
}
function toPaise(v: string, label: string): number {
  const c = v.replace(/[₹,\s]/g, '').replace(/^rs\.?/i, '').replace(/\/-$/, '')
  if (!/^\d+(\.\d{1,2})?$/.test(c)) throw new Error(`${label}: “${v}” is not an amount`)
  return Math.round(Number(c) * 100)
}
function toPct(v: string, label: string): number {
  const c = v.replace(/%/g, '').trim()
  const n = Number(c)
  if (!/^\d+(\.\d+)?$/.test(c) || n > 100) throw new Error(`${label}: “${v}” is not a percentage from 0 to 100`)
  return Math.round(n < 1 && c.includes('.') ? n * 100 : n) // 0.7 from an Excel % cell = 70
}
const toPhone = (v: string) => normalizePhone(v) // Indian: 10 digits; another country: "+971501234567"
const toYes = (v: string, label: string) => { const s = v.trim().toLowerCase(); if (['yes', 'y', 'true', '1', 'haan', 'ha'].includes(s)) return true; if (['no', 'n', 'false', '0', 'nahi'].includes(s)) return false; throw new Error(`${label}: write Yes or No`) }
const at = (day: string) => new Date(`${day}T10:00:00+05:30`).toISOString() // a day in a file: 10 am in India

type Row = Record<string, string>
const label = (kind: Kind, key: string) => {
  const m = key.match(/^fu(\d+)_(.+)$/)
  if (m) { const f = KINDS[kind].followUps?.find((x) => x.key === m[2]); return `Follow-up ${m[1]} ${f?.label ?? m[2]}` }
  return KINDS[kind].fields.find((f) => f.key === key)?.label ?? key
}

// ---- uploading ---------------------------------------------------------------------------------------------------------
class CheckOnly extends Error {}

/**
 * Uploads the rows of a sheet (first row = headers) into the actor's branch. `checkOnly`: everything is tried and then
 * rolled back, so the report shows what would happen. The caller wraps this in withTenant.
 */
export async function uploadRows(tx: Tx, actor: Actor, kind: Kind, sheet: string[][], checkOnly: boolean): Promise<UploadReport> {
  if (!mayUpload(actor, kind)) throw new Error('Forbidden: bulk upload')
  if (!actor.branchId && !KINDS[kind].anyBranch) throw new Error('Pick the branch to upload into')
  const d = KINDS[kind]
  const head = sheet[0] ?? []
  const keys = head.map((h) => headerKey(kind, h))
  const ignored = head.filter((h, i) => h.trim() && !keys[i])
  const missing = d.fields.filter((f) => f.required && !keys.includes(f.key)).map((f) => f.label)
  if (missing.length) throw new Error(`The file has no column for: ${missing.join(', ')}. Download the sample again and keep its headers.`)
  const usesFollowUps = keys.some((k) => k?.startsWith('fu'))
  if (usesFollowUps && !can(actor, 'followup', d.area as Resource)) throw new Error('Follow-up columns need “Follow up” in this area')

  const lists = await loadLists(tx, actor.branchId)
  const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ')
  const find = (list: ListName, v: string, lbl: string) => {
    const s = norm(v)
    const hit = lists[list].find((x) => norm(x.name) === s || ((list === 'Staff' || list === 'Trainers' || list === 'Branches' || list === 'B2B partners') && norm(x.extra ?? '') === s) || (list === 'Roles' && norm(x.id) === s))
    if (!hit) throw new Error(`${lbl}: “${v}” is not in the list (${list}). Pick it from the drop-down or fix the spelling`)
    return hit
  }
  const staffOf = (v: string | undefined, lbl: string) => (v ? find('Staff', v, lbl).id : null)

  const rep: UploadReport = { kind, checkOnly, total: 0, created: 0, skipped: 0, rejects: [], ignored, followUps: 0 }
  const body = sheet.slice(1)
  const run = async () => {
    for (let i = 0; i < body.length; i++) {
      const cells = body[i]
      if (!cells || cells.every((c) => !String(c ?? '').trim())) continue // an empty line
      const r: Row = {}
      keys.forEach((k, j) => { if (k) r[k] = String(cells[j] ?? '').trim() })
      // the sample's example row ("e.g. …" in every filled cell), left in: never uploaded
      const filled = Object.values(r).filter(Boolean)
      if (filled.length && filled.every((v) => /^e\.g\./i.test(v))) continue
      rep.total++
      const line = i + 2
      const name = [r.first_name, r.last_name].filter(Boolean).join(' ') || r.name || r.title || r.reg_no || r.legacy_reg_no || r.remark || r.phone || r.email || ''
      const need = (k: string) => { if (!r[k]) throw new Error(`${label(kind, k)} is required`); return r[k] }
      const opt = (k: string) => r[k] || null
      await tx.execute(sql`savepoint bulk_row`)
      try {
        const res = await ROW[kind]({ tx, actor, r, need, opt, find, staffOf, lbl: (k) => label(kind, k), onFollowUp: () => rep.followUps++ })
        rep[res]++
        await tx.execute(sql`release savepoint bulk_row`)
      } catch (e) {
        await tx.execute(sql`rollback to savepoint bulk_row`)
        const zod = (e as { issues?: { message: string; path: (string | number)[] }[] }).issues
        const cause = (e as { cause?: { message?: string } }).cause?.message
        rep.rejects.push({ line, name, reason: (zod ? zod.map((z) => z.message).join('; ') : cause ?? (e instanceof Error ? e.message : String(e))).slice(0, 300) })
      }
    }
  }
  if (!checkOnly) { await run(); return rep }
  // a check: the same work, all taken back at the end
  await tx.execute(sql`savepoint bulk_check`)
  try { await run(); throw new CheckOnly() } catch (e) { if (!(e instanceof CheckOnly)) throw e } finally { await tx.execute(sql`rollback to savepoint bulk_check`) }
  return rep
}

type Ctx = {
  tx: Tx; actor: Actor; r: Row; need: (k: string) => string; opt: (k: string) => string | null
  find: (list: ListName, v: string, lbl: string) => { id: string; name: string; extra?: string; pct?: string | null }
  staffOf: (v: string | undefined, lbl: string) => string | null; lbl: (k: string) => string; onFollowUp: () => void
}
type Done = 'created' | 'skipped'

/** The follow-ups of a row, in order: those with a date. */
function followUpsOf(r: Row) {
  const out: { n: number; date: string; v: Row }[] = []
  for (let n = 1; n <= MAX_FOLLOW_UPS; n++) {
    const v: Row = {}
    for (const [k, val] of Object.entries(r)) { const m = k.match(/^fu(\d+)_(.+)$/); if (m && +m[1] === n) v[m[2]] = val }
    if (Object.values(v).some(Boolean)) {
      if (!v.date) throw new Error(`Follow-up ${n} date is required when follow-up ${n} is filled in`)
      out.push({ n, date: toDate(v.date, `Follow-up ${n} date`), v })
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date))
}

/** A student of this branch by registration no., new or old (as uploaded). */
async function studentOf(c: Ctx, key = 'reg_no') {
  const no = c.need(key)
  const [reg] = (await c.tx.execute<{ id: string; person_id: string; status: string }>(sql`select id, person_id, status from registrations where branch_id = ${c.actor.branchId}
    and (lower(reg_no) = lower(${no}) or lower(legacy_reg_no) = lower(${no})) and deleted_at is null order by created_at desc limit 1`)).rows
  if (!reg) throw new Error(`No student with registration no. “${no}” in this branch`)
  return reg
}
const DAY = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']
/** "Mon-Fri", "Mon, Wed, Fri", "1,3,5" -> ISO weekdays (1 = Monday). */
function toDays(v: string, label: string): number[] {
  const idx = (x: string) => { const n = /^[1-7]$/.test(x) ? Number(x) - 1 : DAY.indexOf(x.slice(0, 3)); if (n < 0) throw new Error(`${label}: “${v}” — write days like Mon-Fri or Mon, Wed, Fri`); return n }
  const out = new Set<number>()
  for (const part of v.toLowerCase().replace(/\s*(-|to)\s*/g, '-').split(/[,/\s&]+/).filter(Boolean)) {
    const [a, b] = part.split('-')
    if (b === undefined) { out.add(idx(a) + 1); continue }
    for (let d = idx(a), end = idx(b), n = 0; n < 7; d = (d + 1) % 7, n++) { out.add(d + 1); if (d === end) break }
  }
  return [...out].sort((x, y) => x - y)
}
const toTime = (v: string, label: string) => {
  const m = v.trim().match(/^(\d{1,2})[:.](\d{2})(?::\d{2})?\s*(am|pm)?$/i)
  if (!m) { const f = Number(v); if (f > 0 && f < 1) { const mins = Math.round(f * 1440); return `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}` } throw new Error(`${label}: “${v}” — write a time like 09:30`) }
  let h = Number(m[1]); const pm = m[3]?.toLowerCase() === 'pm'
  if (m[3]) h = (h % 12) + (pm ? 12 : 0)
  if (h > 23) throw new Error(`${label}: “${v}” is not a time`)
  return `${String(h).padStart(2, '0')}:${m[2]}`
}

const courseOf = (c: Ctx) => {
  const course = c.opt('course') ? c.find('Courses', c.r.course, c.lbl('course')) : null
  const departmentId = c.opt('department') ? c.find('Course categories', c.r.department, c.lbl('department')).id : course?.extra ?? null
  return { courseId: course?.id ?? null, departmentId }
}
const personOf = (c: Ctx) => ({ firstName: c.need('first_name'), lastName: c.opt('last_name'), phone: toPhone(c.need('phone')), altPhone: c.opt('alt_phone') ? toPhone(c.r.alt_phone) : null, email: c.opt('email') })

const ROW: Record<Kind, (c: Ctx) => Promise<Done>> = {
  // ---- random calls, with their follow-up calls
  async calls(c) {
    const { tx, actor, r } = c
    const day = c.opt('call_date') ? toDate(r.call_date, c.lbl('call_date')) : todayIST()
    const ph = toPhone(c.need('phone'))
    const [dup] = (await tx.execute(sql`select 1 from calls k join persons p on p.id = k.person_id where k.branch_id = ${actor.branchId} and p.phone_norm = ${ph}
      and (k.called_at at time zone 'Asia/Kolkata')::date = ${day}::date and k.deleted_at is null limit 1`)).rows
    if (dup) return 'skipped'
    const fus = followUpsOf(r)
    const interest = c.opt('interest_pct') != null ? toPct(r.interest_pct, c.lbl('interest_pct')) : null
    const { courseId, departmentId } = courseOf(c)
    const status = c.opt('status') ? c.find('Call statuses', r.status, c.lbl('status')).name : null
    const { call } = await logCall(tx, actor, {
      person: personOf(c), qualification: c.opt('qualification'), collegeName: c.opt('college'), departmentId, courseId,
      proposedFee: c.opt('proposed_fee') ? toPaise(r.proposed_fee, c.lbl('proposed_fee')) : null,
      // with follow-ups, the first call is "in process" until them; the row's status / next date come after them
      status: fus.length ? 'In process' : status, interested: interest == null ? null : interest > 0, interestPct: interest && interest > 0 ? interest : null,
      expectedVisitDate: !fus.length && c.opt('expected_visit_date') ? toDate(r.expected_visit_date, c.lbl('expected_visit_date')) : null,
      deadReason: fus.length ? null : c.opt('dead_reason'), callRemark: c.opt('call_remark'), remarks: c.opt('remarks'),
      followUpDate: fus.length ? fus[0].date : c.opt('follow_up_date') ? toDate(r.follow_up_date, c.lbl('follow_up_date')) : null,
      categoryId: c.opt('lead_category') ? c.find('Lead categories', r.lead_category, c.lbl('lead_category')).id : null,
    }, { quiet: true })
    const by = c.staffOf(r.staff, c.lbl('staff'))
    await tx.update(calls).set({ calledAt: new Date(at(day)), ...(by ? { receivedBy: by } : {}) }).where(eq(calls.id, call.id))
    for (const [j, f] of fus.entries()) {
      const lastOne = j === fus.length - 1
      // the row's Status is where the call stands now: the last follow-up ends in it
      const own = f.v.status ? c.find('Call statuses', f.v.status, `Follow-up ${f.n} status`).name : null
      const st = lastOne && status ? status : own ?? 'In process'
      const next = f.v.next ? toDate(f.v.next, `Follow-up ${f.n} next date`) : !lastOne ? fus[j + 1].date : c.opt('follow_up_date') ? toDate(r.follow_up_date, c.lbl('follow_up_date')) : null
      const pct = f.v.interest_pct ? toPct(f.v.interest_pct, `Follow-up ${f.n} interest %`) : null
      const fb = c.staffOf(f.v.staff, `Follow-up ${f.n} by`)
      await followUpCall(tx, actor, {
        callId: call.id, calledAt: at(f.date), status: st, remarks: null, callRemark: f.v.remark || null, nextFollowUp: next,
        interested: pct == null ? undefined : pct > 0, interestPct: pct && pct > 0 ? pct : null,
        expectedVisitDate: st === 'Will visit' ? (c.opt('expected_visit_date') ? toDate(r.expected_visit_date, c.lbl('expected_visit_date')) : next) : null,
        deadReason: st === 'Dead lead' ? c.opt('dead_reason') ?? f.v.remark ?? 'Not interested' : null,
      }, { byUser: fb })
      c.onFollowUp()
    }
    return 'created'
  },

  // ---- leads and enquiries: details, follow-ups in date order, then the status
  async leads(c) {
    const { tx, actor, r } = c
    const ref = c.opt('ref')
    const day = c.opt('date') ? toDate(r.date, c.lbl('date')) : todayIST()
    const ph = toPhone(c.need('phone'))
    if (ref) {
      const [dup] = await tx.select({ id: enquiries.id }).from(enquiries).where(and(eq(enquiries.branchId, actor.branchId!), eq(enquiries.legacyRef, ref)))
      if (dup) return 'skipped'
    } else {
      const [dup] = (await tx.execute(sql`select 1 from enquiries e join persons p on p.id = e.person_id where e.branch_id = ${actor.branchId} and p.phone_norm = ${ph}
        and (e.created_at at time zone 'Asia/Kolkata')::date = ${day}::date and e.deleted_at is null limit 1`)).rows
      if (dup) return 'skipped'
    }
    const fus = followUpsOf(r)
    const visited = c.opt('visited') ? toYes(r.visited, c.lbl('visited')) : false
    const interest = c.opt('interest_pct') ? toPct(r.interest_pct, c.lbl('interest_pct')) : null
    const { courseId, departmentId } = courseOf(c)
    const by = c.staffOf(r.staff, c.lbl('staff'))
    const status = c.opt('status') ? c.find('Lead statuses', r.status.replace(/[\s-]+/g, '_'), c.lbl('status')).name : 'new'
    const next = c.opt('follow_up_date') ? toDate(r.follow_up_date, c.lbl('follow_up_date')) : null
    const { enquiry } = await createEnquiry(tx, actor, {
      person: personOf(c),
      lead: {
        interested: interest == null ? null : interest > 0, interestPct: interest && interest > 0 ? interest : null, visited, callDone: !!c.opt('call_remark'),
        callAt: c.opt('call_remark') ? at(day) : null, callRemark: c.opt('call_remark'), location: c.opt('location'),
        categoryId: c.opt('lead_category') ? c.find('Lead categories', r.lead_category, c.lbl('lead_category')).id : null,
      },
      sourceId: c.opt('source') ? c.find('Sources', r.source, c.lbl('source')).id : null, departmentId, courseId,
      classModeId: c.opt('class_mode') ? c.find('Class modes', r.class_mode, c.lbl('class_mode')).id : null,
      courseFee: c.opt('course_fee') ? toPaise(r.course_fee, c.lbl('course_fee')) : null,
      proposedFee: c.opt('proposed_fee') ? toPaise(r.proposed_fee, c.lbl('proposed_fee')) : null,
      expectedJoinDate: c.opt('expected_join_date') ? toDate(r.expected_join_date, c.lbl('expected_join_date')) : null,
      followUpDate: fus.length ? fus[0].date : status === 'new' ? next : null, remarks: c.opt('remarks'),
    }, { quiet: true })
    await tx.update(enquiries).set({ createdAt: new Date(at(day)), ...(ref ? { legacyRef: ref } : {}), ...(by ? { assignedTo: by, createdBy: by } : {}), ...(visited ? { visitedAt: new Date(at(day)) } : {}) }).where(eq(enquiries.id, enquiry.id))
    for (const [j, f] of fus.entries()) {
      const lastOne = j === fus.length - 1
      const nx = f.v.next ? toDate(f.v.next, `Follow-up ${f.n} next date`) : !lastOne ? fus[j + 1].date : next ?? f.date
      const pct = f.v.interest_pct ? toPct(f.v.interest_pct, `Follow-up ${f.n} interest %`) : null
      const fb = c.staffOf(f.v.staff, `Follow-up ${f.n} by`)
      await followUpLead(tx, actor, { enquiryId: enquiry.id, calledAt: at(f.date), nextFollowUp: nx, callRemark: f.v.remark || null, interested: pct == null ? undefined : pct > 0, interestPct: pct && pct > 0 ? pct : null }, { byUser: fb })
      c.onFollowUp()
    }
    // the status the row ends in (follow_up with follow-ups is where they already are)
    if (status !== 'new' && !(status === 'follow_up' && fus.length)) {
      await transitionEnquiry(tx, actor, {
        enquiryId: enquiry.id, to: status as 'contacted', followUpDate: ['contacted', 'follow_up', 'demo'].includes(status) ? next : null,
        notJoinedReasonId: c.opt('not_joined_reason') ? c.find('Not-joined reasons', r.not_joined_reason, c.lbl('not_joined_reason')).id : null, note: c.opt('remarks') ?? 'Bulk upload',
      })
    } else if (fus.length && next) await tx.update(enquiries).set({ nextFollowUp: next }).where(eq(enquiries.id, enquiry.id))
    return 'created'
  },

  // ---- admissions with the fees already paid
  async registrations(c) {
    const { tx, actor, r } = c
    const legacy = c.need('legacy_reg_no')
    const [dup] = await tx.select({ id: registrations.id }).from(registrations).where(and(eq(registrations.branchId, actor.branchId!), eq(registrations.legacyRegNo, legacy)))
    if (dup) return 'skipped'
    const { courseId, departmentId } = courseOf(c)
    if (!departmentId) throw new Error('Course category is required')
    const enrolled = toDate(c.need('enrollment_date'), c.lbl('enrollment_date'))
    const totalFee = toPaise(c.need('total_fee'), c.lbl('total_fee'))
    const paid = c.opt('paid_to_date') ? toPaise(r.paid_to_date, c.lbl('paid_to_date')) : 0
    if (paid > totalFee) throw new Error('Paid so far is more than the total fee')
    const status = c.opt('status') ? c.find('Admission statuses', r.status.replace(/[\s-]+/g, '_'), c.lbl('status')).name : 'active'
    const next = c.opt('next_due_date') || c.opt('next_due_amount')
      ? { dueDate: toDate(c.need('next_due_date'), c.lbl('next_due_date')), amount: toPaise(c.need('next_due_amount'), c.lbl('next_due_amount')) } : null
    const reg = await createRegistration(tx, actor, {
      person: personOf(c),
      profile: { fatherName: c.opt('father_name'), dob: c.opt('dob') ? toDate(r.dob, c.lbl('dob')) : null, altPhone: c.opt('alt_phone') ? toPhone(r.alt_phone) : null, guardianPhone: c.opt('guardian_phone') ? toPhone(r.guardian_phone) : null, email: c.opt('email'), address: c.opt('address') },
      departmentId, courseId, classModeId: c.opt('class_mode') ? c.find('Class modes', r.class_mode, c.lbl('class_mode')).id : null,
      enrollmentDate: enrolled, totalFee,
    }, { quiet: true })
    await tx.update(registrations).set({ legacyRegNo: legacy, createdAt: new Date(at(enrolled)) }).where(eq(registrations.id, reg.id))
    await postOpeningBalance(tx, actor, reg, paid, next)
    const note = c.opt('remarks') ? `Bulk upload: ${r.remarks}` : 'Bulk upload'
    if (status === 'on_hold' || status === 'discontinued') await transitionRegistration(tx, actor, { registrationId: reg.id, to: status, note })
    if (status === 'completed') {
      await tx.update(registrations).set({ status: 'completed' }).where(eq(registrations.id, reg.id))
      await tx.insert(registrationEvents).values({ registrationId: reg.id, branchId: actor.branchId!, byUser: actor.userId, fromStatus: 'active', toStatus: 'completed', note })
    }
    return 'created'
  },

  // ---- website leads (head office): routed as if they came from the website, quietly
  async college_leads(c) {
    const { tx, actor, r } = c
    const collegeName = c.need('college').trim()
    const ph = c.opt('phone') ? toPhone(r.phone) : null
    const college = await findCollege(tx, { name: collegeName })
    if (ph) {
      const [dup] = (await tx.execute(sql`select 1 from college_leads where phone_norm = ${ph} and (college_id = ${college?.id ?? null}::uuid or lower(college_name) = lower(${college?.name ?? collegeName})) limit 1`)).rows
      if (dup) return 'skipped'
    }
    const branchId = c.opt('branch') ? c.find('Branches', r.branch, c.lbl('branch')).id : null
    const res = await ingestCollegeLead(tx, { source: 'upload', name: c.need('name'), phone: ph, email: c.opt('email'), course: c.opt('course'), department: c.opt('department'), yearOfStudy: c.opt('year'), location: c.opt('location'), message: c.opt('message'), college, collegeName }, { branchId, by: 'manual', byUser: actor.userId, quiet: true })
    return res.status === 'duplicate' ? 'skipped' : 'created'
  },
  async web_leads(c) {
    const { tx, actor, r } = c
    const site = c.need('website').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '')
    const day = c.opt('date') ? toDate(r.date, c.lbl('date')) : todayIST()
    const ph = c.opt('phone') ? toPhone(r.phone) : null
    if (!c.opt('external_id') && ph) {
      const [dup] = (await tx.execute(sql`select 1 from web_leads where site_host = ${site} and phone_norm = ${ph}
        and (submitted_at at time zone 'Asia/Kolkata')::date = ${day}::date limit 1`)).rows
      if (dup) return 'skipped'
    }
    const branchId = c.opt('branch') ? c.find('Branches', r.branch, c.lbl('branch')).id : null
    const res = await ingestWebLead(tx, {
      site, sourceUrl: c.opt('page'), externalId: c.opt('external_id'), name: c.need('name'), phone: ph, email: c.opt('email'),
      course: c.opt('course'), location: c.opt('location'), message: c.opt('message'), submittedAt: at(day),
    }, { quiet: true, branchId, byUser: actor.userId })
    return res.status === 'duplicate' ? 'skipped' : 'created'
  },

  // ---- B2B leads for a partner: into the B2B inbox in their name, with their % of today
  async b2b_leads(c) {
    const { tx, r } = c
    const p = c.find('B2B partners', c.need('partner'), c.lbl('partner'))
    return addPartnerLead(tx, { id: p.id, commissionPct: p.pct ?? null }, {
      name: c.need('name'), phone: c.need('phone'), email: c.opt('email'), course: c.opt('course'), qualification: c.opt('qualification'), location: c.opt('location'), remarks: r.remarks || null,
    }, 'upload')
  },

  // ---- transfer requests (the other branch accepts or turns each down)
  async transfers(c) {
    const { tx, actor } = c
    const reg = await studentOf(c)
    const to = c.find('Branches', c.need('to_branch'), c.lbl('to_branch'))
    const [open] = (await tx.execute(sql`select 1 from registration_transfers where from_registration_id = ${reg.id} and status = 'pending'`)).rows
    if (open) return 'skipped'
    await assertTransferBranch(to.id)
    await requestTransfer(tx, actor, { registrationId: reg.id, toBranchId: to.id, reason: c.need('reason') })
    return 'created'
  },

  // ---- fee payments: a receipt each
  async payments(c) {
    const { tx, actor, r } = c
    const no = c.need('reg_no')
    const [reg] = (await tx.execute<{ id: string }>(sql`select id from registrations where branch_id = ${actor.branchId} and (lower(reg_no) = lower(${no}) or lower(legacy_reg_no) = lower(${no})) limit 1`)).rows
    if (!reg) throw new Error(`No student with registration no. “${no}” in this branch`)
    const day = toDate(c.need('paid_on'), c.lbl('paid_on'))
    const amount = toPaise(c.need('amount'), c.lbl('amount'))
    const txn = c.opt('txn_ref')
    const [dup] = (await tx.execute(sql`select 1 from v_live_payments p where p.registration_id = ${reg.id} and p.amount = ${amount}
      and (p.paid_at at time zone 'Asia/Kolkata')::date = ${day}::date and (${txn}::text is null or p.txn_ref = ${txn}) limit 1`)).rows
    if (dup) return 'skipped'
    await recordPayment(tx, actor, {
      registrationId: reg.id, amount, modeId: c.find('Payment modes', c.need('mode'), c.lbl('mode')).id, txnRef: txn, paidOn: day === todayIST() ? null : day,
      remark: c.opt('remark'), nextInstallmentDate: c.opt('next_date') ? toDate(r.next_date, c.lbl('next_date')) : null,
      nextInstallmentAmount: c.opt('next_amount') ? toPaise(r.next_amount, c.lbl('next_amount')) : null,
    })
    return 'created'
  },

  // ---- student details: only the filled-in cells change
  async student_details(c) {
    const { tx, actor, r } = c
    const reg = await studentOf(c)
    const patch: Record<string, string | null> = {}
    if (c.opt('email')) {
      const email = r.email.trim().toLowerCase()
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error(`E-mail: “${r.email}” is not an e-mail address`)
      const [taken] = (await tx.execute<{ name: string }>(sql`select trim(first_name || ' ' || coalesce(last_name, '')) as name from persons
        where branch_id = ${actor.branchId} and id <> ${reg.person_id} and deleted_at is null and lower(email) = ${email} limit 1`)).rows
      if (taken) throw new Error(`E-mail ${email} is already used by ${taken.name}`)
      patch.email = email
    }
    for (const k of ['alt_phone', 'guardian_phone'] as const) if (c.opt(k)) { const ph = toPhone(r[k]); if (!isValidPhone(ph)) throw new Error(`${c.lbl(k)}: enter a 10-digit number, or the number with its country code (+971 ...)`); patch[k === 'alt_phone' ? 'altPhone' : 'guardianPhone'] = ph }
    if (c.opt('father_name')) patch.fatherName = r.father_name.slice(0, 100)
    if (c.opt('mother_name')) patch.motherName = r.mother_name.slice(0, 100)
    if (c.opt('gender')) patch.gender = c.find('Genders', r.gender, c.lbl('gender')).id
    if (c.opt('dob')) { const d = toDate(r.dob, c.lbl('dob')); if (d > todayIST() || d < '1940-01-01') throw new Error('Date of birth: not a likely date'); patch.dob = d }
    if (c.opt('address')) patch.address = r.address.slice(0, 500)
    if (!Object.keys(patch).length) return 'skipped'
    const [before] = await tx.select().from(persons).where(eq(persons.id, reg.person_id))
    if (Object.entries(patch).every(([k, v]) => String((before as Record<string, unknown>)[k] ?? '') === String(v))) return 'skipped'
    await tx.update(persons).set(patch).where(eq(persons.id, reg.person_id))
    if (patch.email) await moveLoginEmail(tx, actor, reg.person_id, patch.email) // their portal login, if any, moves too
    const { audit } = await import('@/lib/audit')
    await audit(tx, actor, { action: 'update', entity: 'person', entityId: reg.person_id, after: { fields: Object.keys(patch), via: 'bulk upload' } })
    return 'created'
  },

  // ---- fee discounts
  async discounts(c) {
    const { tx, actor } = c
    const reg = await studentOf(c)
    const amount = toPaise(c.need('amount'), c.lbl('amount'))
    const reason = c.need('reason')
    const [dup] = (await tx.execute(sql`select 1 from fee_ledger where registration_id = ${reg.id} and entry_type = 'discount' and amount = ${-amount} and note = ${reason} limit 1`)).rows
    if (dup) return 'skipped'
    await applyDiscount(tx, actor, { registrationId: reg.id, amount, reason })
    return 'created'
  },

  // ---- courses and course categories
  async courses(c) {
    const { tx, actor, r } = c
    const dept = c.find('Course categories', c.need('department'), c.lbl('department'))
    const title = c.need('title')
    const [dup] = await tx.select({ id: courses.id }).from(courses).where(and(eq(courses.departmentId, dept.id), sql`lower(${courses.title}) = lower(${title})`))
    if (dup) return 'skipped'
    const weeks = c.opt('weeks') ? Number(r.weeks) : null
    if (weeks != null && (!Number.isInteger(weeks) || weeks <= 0)) throw new Error(`${c.lbl('weeks')}: write a whole number of weeks`)
    await createCourse(tx, actor, { departmentId: dept.id, title, baseFee: toPaise(c.need('fee'), c.lbl('fee')), durationWeeks: weeks, skills: c.opt('skills') })
    return 'created'
  },
  async course_categories(c) {
    const { tx, actor } = c
    const name = c.need('name')
    const [dup] = await tx.select({ id: departments.id }).from(departments).where(sql`lower(${departments.name}) = lower(${name})`)
    if (dup) return 'skipped'
    await createCategory(tx, actor, { name, remark: c.opt('remark'), headName: c.opt('head') })
    return 'created'
  },

  // ---- staff logins (nothing e-mailed)
  async staff(c) {
    const { tx, actor, r } = c
    const email = c.need('email').trim().toLowerCase()
    const [dup] = await tx.select({ id: users.id }).from(users).where(sql`lower(${users.email}) = ${email} and not ${users.isStudent} and ${users.deletedAt} is null`)
    if (dup) return 'skipped'
    const roles = c.need('roles').split(/[,;]+/).map((x) => x.trim()).filter(Boolean).map((x) => c.find('Roles', x, c.lbl('roles')).id)
    await createUser(tx, actor, { name: c.need('name'), email, phone: c.opt('phone') ? r.phone : null, roles, branchId: actor.branchId })
    return 'created'
  },

  // ---- batches (and their students), students into batches, attendance
  async batches(c) {
    const { tx, actor, r } = c
    const name = c.need('name')
    let [b] = await tx.select({ id: batches.id }).from(batches).where(and(eq(batches.branchId, actor.branchId!), sql`lower(${batches.name}) = lower(${name})`))
    let made = false
    if (!b) {
      const days = c.opt('days') ? toDays(r.days, c.lbl('days')) : null
      const capacity = c.opt('capacity') ? Number(r.capacity) : null
      if (capacity != null && (!Number.isInteger(capacity) || capacity <= 0)) throw new Error(`${c.lbl('capacity')}: write a whole number`)
      const { courseId, departmentId } = courseOf(c)
      if (!departmentId) throw new Error('Course category is required (or give the course)')
      b = await createBatch(tx, actor, {
        name, departmentId, courseId,
        trainerId: c.opt('trainer') ? c.find('Trainers', r.trainer, c.lbl('trainer')).id : null,
        startDate: c.opt('start_date') ? toDate(r.start_date, c.lbl('start_date')) : null, capacity, days,
        startTime: c.opt('start_time') ? toTime(r.start_time, c.lbl('start_time')) : null, endTime: c.opt('end_time') ? toTime(r.end_time, c.lbl('end_time')) : null,
        room: c.opt('room'),
      })
      made = true
    }
    let added = 0
    for (const no of (c.opt('students') ?? '').split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean)) {
      const reg = await studentOf({ ...c, r: { ...r, _s: no }, need: () => no }, '_s')
      const [already] = await tx.select({ id: batchMembers.registrationId }).from(batchMembers).where(and(eq(batchMembers.batchId, b.id), eq(batchMembers.registrationId, reg.id)))
      if (already) continue
      await addBatchMember(tx, actor, b.id, reg.id); added++
    }
    return made || added ? 'created' : 'skipped'
  },
  async batch_members(c) {
    const { tx, actor } = c
    const batch = c.find('Batches', c.need('batch'), c.lbl('batch'))
    const reg = await studentOf(c)
    const [already] = await tx.select({ id: batchMembers.registrationId }).from(batchMembers).where(and(eq(batchMembers.batchId, batch.id), eq(batchMembers.registrationId, reg.id)))
    if (already) return 'skipped'
    await addBatchMember(tx, actor, batch.id, reg.id)
    return 'created'
  },
  async attendance(c) {
    const { tx, actor, r } = c
    const batch = c.find('Batches', c.need('batch'), c.lbl('batch'))
    const day = toDate(c.need('date'), c.lbl('date'))
    if (day > todayIST()) throw new Error('Attendance cannot be for a future day')
    const p = c.need('present').trim().toLowerCase()
    const present = p === 'p' ? true : p === 'a' ? false : toYes(p, c.lbl('present'))
    const reg = await studentOf(c)
    const [joined] = (await tx.execute<{ start: string }>(sql`select coalesce(joining_date, enrollment_date)::text as start from registrations where id = ${reg.id}`)).rows
    if (joined && day < joined.start) throw new Error(`Before the student's joining date (${joined.start}): attendance counts from the day they joined`)
    const [before] = (await tx.execute<{ present: boolean }>(sql`select a.present from attendance a join class_sessions s on s.id = a.session_id
      where s.batch_id = ${batch.id} and s.session_date = ${day}::date and a.registration_id = ${reg.id} limit 1`)).rows
    if (before && before.present === present) return 'skipped'
    const [existing] = (await tx.execute<{ id: string; topic: string | null }>(sql`select id, topic from class_sessions where batch_id = ${batch.id} and session_date = ${day}::date`)).rows
    const s = existing && !c.opt('topic') ? existing : await createSession(tx, actor, { batchId: batch.id, sessionDate: day, topic: c.opt('topic') ?? existing?.topic ?? null })
    await markAttendance(tx, actor, s.id, [{ registrationId: reg.id, present }], { byImport: true })
    return 'created'
  },

  // ---- expenses
  async expenses(c) {
    const { tx, actor, r } = c
    const day = toDate(c.need('date'), c.lbl('date'))
    const cat = c.find('Expense categories', c.need('category'), c.lbl('category'))
    const amount = toPaise(c.need('amount'), c.lbl('amount'))
    const remark = c.need('remark')
    const [dup] = (await tx.execute(sql`select 1 from expenses where branch_id = ${actor.branchId} and spent_on = ${day}::date and category_id = ${cat.id} and amount = ${amount} and remark = ${remark} limit 1`)).rows
    if (dup) return 'skipped'
    await createExpense(tx, actor, {
      categoryId: cat.id, amount: amount / 100, spentOn: day, remark, otherLabel: c.opt('other'), paidTo: c.opt('paid_to'),
      modeId: c.opt('mode') ? c.find('Payment modes', r.mode, c.lbl('mode')).id : null, branchId: actor.branchId,
    })
    return 'created'
  },
}
