// The same person in other branches. People are kept per branch, so a student known in Mohali is a stranger to
// Phagwara's tables. While a call, lead, enquiry or admission is typed in, the mobile number, e-mail and date of birth
// (with the first name) are looked up in every branch, and what each branch has on them (a call, a lead, an
// admission) is shown, with the details to copy in. Read on the server's own connection: only these few matches.
import { sql } from 'drizzle-orm'
import { z } from 'zod'
import { can } from '@/lib/auth/permissions'
import { withSystem, type Actor } from '@/lib/db/withTenant'
import { normalizePhone } from './phone'

export type BranchMatch = {
  personId: string; branchId: string; branch: string; sameBranch: boolean; matchedOn: ('mobile' | 'email' | 'dob')[]
  firstName: string; lastName: string | null; phone: string; altPhone: string | null; email: string | null; dob: string | null; gender: string | null
  fatherName: string | null; motherName: string | null; address: string | null
  records: { kind: 'admission' | 'lead' | 'call'; no: string | null; status: string; course: string | null; at: string }[]
}

const query = z.object({
  phone: z.string().max(30).optional().nullable(),
  email: z.string().max(200).optional().nullable(),
  dob: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable().or(z.literal('')),
  firstName: z.string().max(100).optional().nullable(),
  /** a person already open (e.g. a student's profile): left out of the matches */
  excludePersonId: z.string().uuid().optional().nullable(),
})
export type MatchQuery = z.input<typeof query>

/** Anyone who adds people or looks at students may ask. */
export const mayMatch = (a: Actor) => a.role !== 'student' && (can(a, 'create', 'call') || can(a, 'create', 'enquiry') || can(a, 'create', 'registration') || can(a, 'read', 'registration'))

export async function branchMatches(actor: Actor, raw: MatchQuery): Promise<BranchMatch[]> {
  if (!mayMatch(actor)) throw new Error('Forbidden: look up people')
  const q = query.parse(raw)
  const phone = q.phone ? normalizePhone(q.phone) : ''
  const email = q.email?.trim().toLowerCase() || ''
  const first = q.firstName?.trim().toLowerCase() || ''
  const dob = q.dob || ''
  const byPhone = phone.length === 10, byEmail = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email), byDob = !!dob && first.length >= 2
  if (!byPhone && !byEmail && !byDob) return []
  return withSystem(async (tx) => {
    const people = (await tx.execute<{
      id: string; branch_id: string; branch: string; first_name: string; last_name: string | null; phone: string; alt_phone: string | null; email: string | null
      dob: string | null; gender: string | null; father_name: string | null; mother_name: string | null; address: string | null; m_phone: boolean; m_email: boolean; m_dob: boolean
    }>(sql`
      select p.id, p.branch_id, b.name as branch, p.first_name, p.last_name, p.phone, p.alt_phone, p.email, p.dob::text, p.gender, p.father_name, p.mother_name, p.address,
        ${byPhone ? sql`(p.phone_norm = ${phone} or right(regexp_replace(coalesce(p.alt_phone, ''), '\\D', '', 'g'), 10) = ${phone})` : sql`false`} as m_phone,
        ${byEmail ? sql`lower(p.email) = ${email}` : sql`false`} as m_email,
        ${byDob ? sql`(p.dob = ${dob}::date and lower(p.first_name) = ${first})` : sql`false`} as m_dob
      from persons p join branches b on b.id = p.branch_id
      where p.deleted_at is null ${q.excludePersonId ? sql`and p.id <> ${q.excludePersonId}::uuid` : sql``} and (
        ${byPhone ? sql`p.phone_norm = ${phone}` : sql`false`}
        or ${byEmail ? sql`lower(p.email) = ${email}` : sql`false`}
        or ${byDob ? sql`(p.dob = ${dob}::date and lower(p.first_name) = ${first})` : sql`false`})
      order by (p.branch_id = ${actor.branchId}::uuid) desc nulls last, p.created_at desc limit 8`)).rows
    if (!people.length) return []
    const ids = sql.join(people.map((p) => sql`${p.id}::uuid`), sql`, `)
    const recs = (await tx.execute<{ person_id: string; kind: 'admission' | 'lead' | 'call'; no: string | null; status: string; course: string | null; at: string }>(sql`
      select r.person_id, 'admission' as kind, r.reg_no as no, r.status::text as status, coalesce(c.title, r.custom_course_title) as course, r.created_at as at
        from registrations r left join courses c on c.id = r.course_id where r.person_id in (${ids}) and r.deleted_at is null
      union all
      select e.person_id, 'lead', e.enquiry_no, e.status::text, c.title, e.created_at
        from enquiries e left join courses c on c.id = e.course_id where e.person_id in (${ids}) and e.deleted_at is null
      union all
      select k.person_id, 'call', null, coalesce(k.status, 'logged'), null, k.called_at
        from calls k where k.person_id in (${ids}) and k.deleted_at is null and k.enquiry_id is null
      order by at desc`)).rows
    return people.map((p) => ({
      personId: p.id, branchId: p.branch_id, branch: p.branch, sameBranch: p.branch_id === actor.branchId,
      matchedOn: [...(p.m_phone ? ['mobile' as const] : []), ...(p.m_email ? ['email' as const] : []), ...(p.m_dob ? ['dob' as const] : [])],
      firstName: p.first_name, lastName: p.last_name, phone: p.phone, altPhone: p.alt_phone, email: p.email, dob: p.dob, gender: p.gender,
      fatherName: p.father_name, motherName: p.mother_name, address: p.address,
      records: recs.filter((r) => r.person_id === p.id).slice(0, 5).map((r) => ({ kind: r.kind, no: r.no, status: r.status, course: r.course, at: new Date(r.at).toISOString() })),
    }))
  })
}
