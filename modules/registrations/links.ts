// Registration links. The office makes a one-time link (reglink:create) and sends it to the student; the student opens
// it (no sign-in) and fills in only their own details. The link can be opened any number of times, on any phone or
// computer, and closes once the details are sent (one submission only), or after 7 days. The request then waits on the Registrations page
// (reglink:read): the counselor opens it in the new-registration form, where the details are already filled in, adds the
// course and the fees, and registers as usual; the link is then marked registered with that registration.
// A link for many students (max_uses > 1, e.g. one link sent to a class): each student who sends their details makes a
// request of their own (a row with parent_id = the link); the link stays open for the next one until max_uses requests
// stand (a request taken back frees its place), it expires, or it is taken back. One mobile number sends once per link.
import { createHash, randomBytes } from 'crypto'
import { sql } from 'drizzle-orm'
import { z } from 'zod'
import { audit } from '@/lib/audit'
import { assertCan, can } from '@/lib/auth/permissions'
import { withSystem, type Actor, type Tx } from '@/lib/db/withTenant'
import { isValidPhone, PHONE_ERROR } from '@/modules/people/phone'
import { cleanAadhaar, isValidAadhaar } from '@/modules/people/aadhaar'

export const LINK_DAYS = 7
export const MAX_USES = 500
const uuid = z.string().uuid()
const hash = (s: string) => createHash('sha256').update(s).digest('hex')
const TOKEN = /^[\w-]{20,64}$/

const optText = (max = 200) => z.preprocess((v) => (typeof v === 'string' && v.trim() ? v.trim() : null), z.string().max(max).nullable())
/** A field the student must fill in, with the message shown when it is empty. */
const must = (msg: string, max = 200) => z.preprocess((v) => (typeof v === 'string' ? v.trim() : ''), z.string().min(1, msg).max(max))
/** What the student fills in: themselves only (never the course or the fees). All but the other mobile and Aadhaar are required. */
export const linkDetailsInput = z.object({
  firstName: must('Enter your first name', 100),
  lastName: must('Enter your last name', 100),
  phone: z.preprocess((v) => v ?? '', z.string().trim().refine(isValidPhone, PHONE_ERROR)),
  altPhone: optText(20),
  email: z.preprocess((v) => (typeof v === 'string' ? v.trim() : ''), z.string().min(1, 'Enter your e-mail address').email('Enter a valid e-mail address, like name@example.com')),
  dob: z.preprocess((v) => v ?? '', z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter your date of birth')),
  gender: z.enum(['male', 'female', 'other'], { error: 'Choose your gender' }),
  fatherName: must('Enter your father’s name', 100),
  motherName: must('Enter your mother’s name', 100),
  guardianPhone: z.preprocess((v) => v ?? '', z.string().trim().refine(isValidPhone, `Parent’s number: ${PHONE_ERROR}`)),
  address: must('Enter your address', 500),
  aadhaarNo: z.preprocess((v) => (typeof v === 'string' && v.trim() ? v.trim() : null), z.string().refine(isValidAadhaar, 'Enter a valid 12-digit Aadhaar number').transform(cleanAadhaar).nullable()),
  occupationTypeId: z.preprocess((v) => (v ? v : ''), z.string().uuid('Choose what you are (student, working…)')),
  qualification: must('Enter your qualification'),
  schoolOrCollege: must('Enter your school, college or company'),
})
export type LinkDetails = z.output<typeof linkDetailsInput>

export type RegLinkRow = {
  id: string; branchId: string; branch: string; status: 'open' | 'submitted' | 'registered' | 'cancelled'; createdAt: string; expiresAt: string; openedAt: string | null; submittedAt: string | null
  createdBy: string | null; name: string | null; phone: string | null; registrationId: string | null; regNo: string | null
  /** how many students may send their details with the link (1 = one student) and how many have (requests not taken back) */
  maxUses: number; used: number; shared: boolean
}

/** The office makes a one-time link; the token is shown once (only its hash is kept). */
export async function createRegLink(tx: Tx, actor: Actor, rawMax: unknown = 1) {
  assertCan(actor, 'create', 'reglink')
  if (!actor.branchId) throw new Error('Pick the branch first (top left)')
  const maxUses = z.coerce.number().int('Enter a whole number of students').min(1, 'At least 1 student').max(MAX_USES, `At most ${MAX_USES} students on one link`).parse(rawMax ?? 1)
  const token = randomBytes(24).toString('base64url')
  const [l] = (await tx.execute<{ id: string; expires_at: string }>(sql`
    insert into registration_links (branch_id, token_hash, created_by, expires_at, max_uses) values (${actor.branchId}, ${hash(token)}, ${actor.userId}, now() + make_interval(days => ${LINK_DAYS}), ${maxUses})
    returning id, expires_at`)).rows
  await audit(tx, actor, { action: 'create', entity: 'registration_link', entityId: l.id, after: { maxUses } })
  return { id: l.id, token, expiresAt: new Date(l.expires_at).toISOString(), maxUses }
}

/** The links of the branch worked in, newest first: the requests sent in, and the links still open. Head office's reach is every branch, so the branch picked in the switcher is filtered here (none picked = all branches). */
export async function listRegLinks(tx: Tx, actor: Actor): Promise<RegLinkRow[]> {
  if (!can(actor, 'read', 'reglink')) return []
  const rows = (await tx.execute<Record<string, never>>(sql`
    select l.id, l.status, l.created_at, l.expires_at, l.opened_at, l.submitted_at, u.name as created_by, l.details, l.registration_id, r.reg_no, l.max_uses, l.parent_id, l.branch_id, b.name as branch,
      (select count(*)::int from registration_links k where k.parent_id = l.id and k.status <> 'cancelled') as used
    from registration_links l join branches b on b.id = l.branch_id left join users u on u.id = l.created_by left join registrations r on r.id = l.registration_id
    where l.status <> 'cancelled' and (l.status <> 'open' or l.expires_at > now()) and l.created_at > now() - interval '60 days'
      and (${actor.branchId ?? null}::uuid is null or l.branch_id = ${actor.branchId ?? null}::uuid)
    order by (l.status = 'submitted') desc, l.created_at desc limit 200`)).rows as Record<string, unknown>[]
  const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null)
  return rows.map((l) => {
    const d = (l.details ?? null) as LinkDetails | null
    return {
      id: String(l.id), branchId: String(l.branch_id), branch: String(l.branch), status: l.status as RegLinkRow['status'], createdAt: iso(l.created_at)!, expiresAt: iso(l.expires_at)!, openedAt: iso(l.opened_at), submittedAt: iso(l.submitted_at),
      createdBy: (l.created_by as string) ?? null, name: d ? [d.firstName, d.lastName].filter(Boolean).join(' ') : null, phone: d?.phone ?? null,
      registrationId: (l.registration_id as string) ?? null, regNo: (l.reg_no as string) ?? null,
      maxUses: Number(l.max_uses ?? 1), used: Number(l.used ?? 0), shared: Number(l.max_uses ?? 1) > 1 || !!l.parent_id,
    }
  })
}

/** The office takes a link back (sent to the wrong person, or not needed). */
export async function cancelRegLink(tx: Tx, actor: Actor, rawId: string) {
  assertCan(actor, 'create', 'reglink')
  const [l] = (await tx.execute<{ id: string }>(sql`update registration_links set status = 'cancelled' where id = ${uuid.parse(rawId)} and status in ('open', 'submitted') returning id`)).rows
  if (!l) throw new Error('This link is already used or gone')
  await audit(tx, actor, { action: 'cancel', entity: 'registration_link', entityId: l.id })
}

/** The details a student sent, to fill the new-registration form with. */
export async function regLinkDetails(tx: Tx, actor: Actor, rawId: string): Promise<{ id: string; details: LinkDetails } | null> {
  assertCan(actor, 'create', 'registration')
  assertCan(actor, 'read', 'reglink')
  if (!uuid.safeParse(rawId).success) return null
  const [l] = (await tx.execute<{ id: string; details: LinkDetails }>(sql`select id, details from registration_links where id = ${rawId} and status = 'submitted'`)).rows
  return l ?? null
}

/** After the registration is made from a request: the link is done. In the same transaction as the registration. */
export async function markRegLinkUsed(tx: Tx, rawId: string, registrationId: string) {
  const [l] = (await tx.execute<{ id: string }>(sql`update registration_links set status = 'registered', registration_id = ${registrationId} where id = ${uuid.parse(rawId)} and status = 'submitted' returning id`)).rows
  if (!l) throw new Error('This registration request was already registered or taken back')
}

// ---- the student's side (no sign-in): every step checks the token; the link stays open until the details are sent

export type PublicLink = { ok: true; branch: string; occupationTypes: { id: string; value: string }[] } | { ok: false; why: string }

/** Opening the link: works on any phone or computer, as often as needed, until the details are sent. */
export async function openRegLink(token: string): Promise<PublicLink> {
  if (!TOKEN.test(token)) return { ok: false, why: 'This link is not valid.' }
  return withSystem(async (tx) => {
    const [l] = (await tx.execute<{ id: string; status: string; expired: boolean; branch: string; max_uses: number; used: number }>(sql`
      select l.id, l.status, l.expires_at < now() as expired, b.name as branch, l.max_uses,
        (select count(*)::int from registration_links k where k.parent_id = l.id and k.status <> 'cancelled') as used
      from registration_links l join branches b on b.id = l.branch_id
      where l.token_hash = ${hash(token)} and l.parent_id is null for update of l`)).rows
    if (!l || l.status === 'cancelled') return { ok: false, why: 'This link is not valid any more. Ask the institute for a new one.' }
    if (l.status !== 'open') return { ok: false, why: 'Your details were already sent with this link. Thank you! The institute will contact you.' }
    if (l.expired) return { ok: false, why: 'This link has expired. Ask the institute for a new one.' }
    if (l.max_uses > 1 && l.used >= l.max_uses) return { ok: false, why: 'This link is full: the students it was made for have already sent their details. Ask the institute for a new one.' }
    await tx.execute(sql`update registration_links set opened_at = coalesce(opened_at, now()) where id = ${l.id}`)
    const occupationTypes = (await tx.execute<{ id: string; value: string }>(sql`select id, value from lookups where kind = 'occupation_type' and is_active order by sort_order, value`)).rows
    return { ok: true, branch: l.branch, occupationTypes }
  })
}

/** The student sends their details: the link closes (the row lock makes a second send see it closed). */
export async function submitRegLink(token: string, raw: unknown) {
  if (!TOKEN.test(token)) throw new Error('This link is not valid.')
  const d = linkDetailsInput.parse(raw)
  return withSystem(async (tx) => {
    const [l] = (await tx.execute<{ id: string; status: string; expired: boolean; max_uses: number; branch_id: string; created_by: string | null; expires_at: string }>(sql`
      select id, status, expires_at < now() as expired, max_uses, branch_id, created_by, expires_at from registration_links
      where token_hash = ${hash(token)} and parent_id is null for update`)).rows
    if (!l || l.status === 'cancelled') throw new Error('This link is not valid any more. Ask the institute for a new one.')
    if (l.status !== 'open') throw new Error('Your details were already sent with this link. Thank you!')
    if (l.expired) throw new Error('This link has expired. Ask the institute for a new one.')
    if (l.max_uses > 1) {
      // a link for many: this student's own request; the lock on the link makes the count right when two send at once
      const sent = (await tx.execute<{ phone: string | null }>(sql`
        select details->>'phone' as phone from registration_links where parent_id = ${l.id} and status <> 'cancelled'`)).rows
      if (sent.length >= l.max_uses) throw new Error('This link is full: the students it was made for have already sent their details. Ask the institute for a new one.')
      const digits = (p: string | null) => (p ?? '').replace(/\D/g, '').slice(-10)
      if (sent.some((x) => digits(x.phone) === digits(d.phone))) throw new Error('Details with this mobile number were already sent with this link. Thank you! The institute will contact you.')
      await tx.execute(sql`insert into registration_links (branch_id, token_hash, status, created_by, expires_at, opened_at, submitted_at, details, parent_id)
        values (${l.branch_id}, ${hash(`${l.id}:${randomBytes(24).toString('base64url')}`)}, 'submitted', ${l.created_by}, ${l.expires_at}, now(), now(), ${JSON.stringify(d)}::jsonb, ${l.id})`)
      return
    }
    await tx.execute(sql`update registration_links set status = 'submitted', submitted_at = now(), details = ${JSON.stringify(d)}::jsonb where id = ${l.id}`)
  })
}
