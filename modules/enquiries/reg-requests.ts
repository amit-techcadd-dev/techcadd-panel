// "Request registration": a telecaller (or the RM team) whose calls brought a student in asks a counselor of the lead's
// branch to register them. The counselor sees it under Registration requests (and in the bell) and registers the
// student from it; the admission then counts for the one who asked in Team Progress (registrations.credit_to), not
// for the counselor. The ask lives on the lead (enquiries.reg_request_*; migration 0130k).
import { sql } from 'drizzle-orm'
import { z } from 'zod'
import { audit } from '@/lib/audit'
import { assertCan, can } from '@/lib/auth/permissions'
import { withSystem, type Actor, type Tx } from '@/lib/db/withTenant'

const uuid = z.string().uuid('Pick a valid lead')

/** The staff of a branch who can register students (to pick whom to ask). Names only. */
export async function registrationCounselors(branchId: string) {
  return withSystem(async (tx) => (await tx.execute<{ id: string; name: string }>(sql`
    select distinct u.id, u.name from users u join user_roles ur on ur.user_id = u.id
      join roles ro on ro.key = ur.role and ro.kind = 'staff' and 'registration:create' = any(ro.permissions)
    where u.is_active and u.deleted_at is null
      and (u.branch_id = ${branchId}::uuid or exists (select 1 from user_branches ub where ub.user_id = u.id and ub.branch_id = ${branchId}::uuid and ub.access = 'full'))
    order by u.name`)).rows)
}

/** The lead's branch and who can register there: for the "Request registration" form. */
export async function requestRegistrationForm(tx: Tx, actor: Actor, enquiryId: string) {
  assertCan(actor, 'reqreg', 'enquiry')
  const id = uuid.parse(enquiryId)
  const [e] = (await tx.execute<{ branch_id: string; branch: string }>(sql`
    select e.branch_id, b.name as branch from enquiries e join branches b on b.id = e.branch_id where e.id = ${id}`)).rows
  if (!e) throw new Error('Lead not found')
  return { branch: e.branch, counselors: await registrationCounselors(e.branch_id) }
}

export async function requestRegistration(tx: Tx, actor: Actor, raw: { enquiryId: string; counselorId?: string | null; note?: string | null }) {
  assertCan(actor, 'reqreg', 'enquiry')
  const id = uuid.parse(raw.enquiryId)
  const counselorId = raw.counselorId ? z.string().uuid().parse(raw.counselorId) : null
  const note = z.string().trim().max(500, 'Keep the note under 500 characters').parse(raw.note ?? '') || null
  const [e] = (await tx.execute<{ id: string; branch_id: string; status: string; reg: boolean; by: string | null }>(sql`
    select e.id, e.branch_id, e.status::text as status, e.reg_request_by as by,
      exists (select 1 from registrations r where r.enquiry_id = e.id) as reg
    from enquiries e where e.id = ${id} for update`)).rows
  if (!e) throw new Error('Lead not found')
  if (e.reg) throw new Error('This lead is already registered')
  if (e.status === 'dead') throw new Error('This lead is marked dead - revive it first')
  if (e.by && e.by !== actor.userId) throw new Error('Someone else has already requested this registration')
  if (counselorId && !(await registrationCounselors(e.branch_id)).some((c) => c.id === counselorId)) throw new Error('Pick a counselor of the lead’s branch')
  const done = await tx.execute(sql`
    update enquiries set reg_request_by = ${actor.userId}::uuid, reg_request_at = coalesce(reg_request_at, now()), reg_request_to = ${counselorId}::uuid,
      reg_request_note = ${note}, updated_at = now() where id = ${id} returning id`)
  if (!done.rows.length) throw new Error('This lead cannot be changed by you')
  await audit(tx, actor, { action: 'request_registration', entity: 'enquiry', entityId: id, after: { to: counselorId, note } })
}

/** The one who asked takes the request back (or head office / a manager clears it). */
export async function cancelRegistrationRequest(tx: Tx, actor: Actor, enquiryId: string) {
  const id = uuid.parse(enquiryId)
  const [e] = (await tx.execute<{ by: string | null }>(sql`select reg_request_by as by from enquiries where id = ${id} for update`)).rows
  if (!e?.by) throw new Error('There is no registration request on this lead')
  if (e.by !== actor.userId && !can(actor, 'assign', 'lead')) throw new Error('Only the one who asked can take the request back')
  await tx.execute(sql`update enquiries set reg_request_by = null, reg_request_at = null, reg_request_to = null, reg_request_note = null, updated_at = now() where id = ${id}`)
  await audit(tx, actor, { action: 'cancel_registration_request', entity: 'enquiry', entityId: id })
}

export type RegRequestRow = {
  enquiryId: string; name: string; phone: string | null; course: string | null; branchId: string; branch: string; by: string; to: string | null; toMe: boolean
  note: string | null; at: string
}

/** The registration requests waiting in the branches the actor works (not registered yet, not dead): for whoever registers. */
export async function listRegistrationRequests(tx: Tx, actor: Actor): Promise<RegRequestRow[]> {
  if (!can(actor, 'create', 'registration')) return []
  const rows = (await tx.execute<{ id: string; name: string; phone: string | null; course: string | null; branch_id: string; branch: string; by: string; to: string | null; to_id: string | null; note: string | null; at: string }>(sql`
    select e.id, trim(p.first_name || ' ' || coalesce(p.last_name, '')) as name, p.phone, coalesce(c.title, d.name) as course, e.branch_id, b.name as branch,
      ub.name as by, ut.name as to, e.reg_request_to as to_id, e.reg_request_note as note, e.reg_request_at as at
    from enquiries e join persons p on p.id = e.person_id join branches b on b.id = e.branch_id
      left join courses c on c.id = e.course_id left join departments d on d.id = e.department_id
      join users ub on ub.id = e.reg_request_by left join users ut on ut.id = e.reg_request_to
    where e.reg_request_at is not null and e.status <> 'dead' and not exists (select 1 from registrations r where r.enquiry_id = e.id)
      and (${actor.branchId ?? null}::uuid is null or e.branch_id = ${actor.branchId ?? null}::uuid)
    order by (e.reg_request_to = ${actor.userId}::uuid) desc nulls last, e.reg_request_at
    limit 200`)).rows
  return rows.map((r) => ({ enquiryId: r.id, name: r.name, phone: r.phone, course: r.course, branchId: r.branch_id, branch: r.branch, by: r.by, to: r.to, toMe: r.to_id === actor.userId, note: r.note, at: new Date(r.at).toISOString() }))
}
