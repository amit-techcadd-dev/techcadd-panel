// Lead distribution: head office (all branches) or a branch head (own branch, by RLS) hands cold/unworked enquiries
// to telecallers, evenly, oldest first. A telecaller then works them from "My leads", even across branches
// (see the lead policies in migration 0027).
import { sql } from 'drizzle-orm'
import { z } from 'zod'
import { audit } from '@/lib/audit'
import { assertCan } from '@/lib/auth/permissions'
import type { Actor, Tx } from '@/lib/db/withTenant'

export const LEAD_STATUSES = ['new', 'contacted', 'follow_up', 'not_joined', 'dead'] as const
export type LeadStatus = (typeof LEAD_STATUSES)[number]

export type Telecaller = { id: string; name: string; branchCode: string | null; openLeads: number }

/** People who can work a lead queue: active users holding any role with lead:read (or super admin). */
export async function listTelecallers(tx: Tx, actor: Actor): Promise<Telecaller[]> {
  assertCan(actor, 'assign', 'lead')
  const res = await tx.execute<{ id: string; name: string; code: string | null; open: number }>(sql`
    select u.id, u.name, b.code,
      (select count(*)::int from enquiries e where e.assigned_to = u.id and e.status not in ('joined', 'dead')) as open
    from users u left join branches b on b.id = u.branch_id
    where u.is_active and u.deleted_at is null
      and exists (select 1 from user_roles ur join roles r on r.key = ur.role where ur.user_id = u.id and 'lead:read' = any(r.permissions) and r.kind = 'staff')
    order by u.name`)
  return res.rows.map((r) => ({ id: r.id, name: r.name, branchCode: r.code, openLeads: Number(r.open) }))
}

export const poolInput = z.object({
  branchId: z.string().uuid().optional().nullable(), // super admin: one branch or all (null)
  statuses: z.array(z.enum(LEAD_STATUSES)).min(1, 'Pick at least one status'),
  unassignedOnly: z.boolean().default(true),
  olderThanDays: z.number().int().min(0).max(3650).default(0), // "cold": untouched for N days
})
export type PoolInput = z.input<typeof poolInput>

const poolWhere = (i: z.infer<typeof poolInput>, actor: Actor) => sql`
  e.status = any(${`{${i.statuses.join(',')}}`}::enquiry_status[])
  and (${i.branchId ?? null}::uuid is null or e.branch_id = ${i.branchId ?? null})
  and (${actor.role === 'super_admin'} or e.branch_id = ${actor.branchId})
  and (${!i.unassignedOnly} or e.assigned_to is null)
  and e.updated_at <= now() - make_interval(days => ${i.olderThanDays})`

/** How many leads match (shown before distributing). */
export async function leadPool(tx: Tx, actor: Actor, raw: PoolInput): Promise<{ available: number; byBranch: { code: string; n: number }[] }> {
  assertCan(actor, 'assign', 'lead')
  const i = poolInput.parse(raw)
  const rows = (await tx.execute<{ code: string; n: number }>(sql`
    select b.code, count(*)::int as n from enquiries e join branches b on b.id = e.branch_id where ${poolWhere(i, actor)} group by b.code order by b.code`)).rows
  return { available: rows.reduce((s, r) => s + Number(r.n), 0), byBranch: rows.map((r) => ({ code: r.code, n: Number(r.n) })) }
}

export const distributeInput = poolInput.extend({
  telecallerIds: z.array(z.string().uuid()).min(1, 'Pick at least one telecaller'),
  perPerson: z.number().int().min(1).max(500),
})
export type DistributeInput = z.input<typeof distributeInput>

/** Round-robin, oldest lead first, at most perPerson each. Returns how many each person got. */
export async function distributeLeads(tx: Tx, actor: Actor, raw: DistributeInput) {
  assertCan(actor, 'assign', 'lead')
  const i = distributeInput.parse(raw)
  const people = await listTelecallers(tx, actor)
  const chosen = [...new Set(i.telecallerIds)].map((id) => people.find((p) => p.id === id))
  if (chosen.some((p) => !p)) throw new Error('Pick telecallers from the list (someone chosen cannot work leads, or is not in your branch)')
  const leads = (await tx.execute<{ id: string }>(sql`
    select e.id from enquiries e where ${poolWhere(i, actor)} order by e.updated_at, e.created_at limit ${i.perPerson * chosen.length} for update skip locked`)).rows
  if (!leads.length) throw new Error('No leads match these filters')
  const counts: Record<string, number> = {}
  for (let n = 0; n < leads.length; n++) {
    const p = chosen[n % chosen.length]!
    await tx.execute(sql`update enquiries set assigned_to = ${p.id}, assigned_at = now() where id = ${leads[n].id}`)
    counts[p.id] = (counts[p.id] ?? 0) + 1
  }
  const result = chosen.map((p) => ({ id: p!.id, name: p!.name, assigned: counts[p!.id] ?? 0 }))
  await audit(tx, actor, { action: 'distribute_leads', entity: 'enquiry', after: { filters: { branchId: i.branchId ?? 'all', statuses: i.statuses, unassignedOnly: i.unassignedOnly, olderThanDays: i.olderThanDays }, result } })
  return { total: leads.length, result }
}
