// Staff app → Campus Connect: what its routes share: the ticks the panel page hands its screens, and the staff and
// branches a booking or a college can be given to (the same lists, read the same way, as app/(panel)/campus-connect).
import 'server-only'
import { sql } from 'drizzle-orm'
import { withTenant, type Actor } from '@/lib/db/withTenant'
import type { StaffCtx } from '@/modules/portal/staff-app-api'

export const campusCan = (ok: StaffCtx['ok']) => ({
  staff: ok('staff', 'campus'), approve: ok('approve', 'campus'), assign: ok('assign', 'campus'), complete: ok('complete', 'campus'), update: ok('update', 'campus'),
  create: ok('create', 'campus'), plan: ok('plan', 'campus'), export: ok('export', 'campus'), event: ok('create', 'event'), eventOpen: ok('read', 'event'), del: ok('delete', 'campus'),
})

/** Active staff (no students or partners), by name. */
export const staffOptions = (actor: Actor) => withTenant(actor, async (tx) => (await tx.execute<{ id: string; name: string }>(sql`select u.id, u.name from users u where u.is_active and u.deleted_at is null and not exists (select 1 from user_roles ur join roles ro on ro.key = ur.role where ur.user_id = u.id and ro.kind in ('student', 'partner')) order by lower(u.name) limit 2000`)).rows)

export const branchOptions = (actor: Actor) => withTenant(actor, async (tx) => (await tx.execute<{ id: string; name: string }>(sql`select id, name from branch_options()`)).rows)

/** A college row with its times as text. */
export const plainCollege = <T extends { createdAt: Date | string; updatedAt: Date | string }>(c: T) => ({ ...c, createdAt: new Date(c.createdAt).toISOString(), updatedAt: new Date(c.updatedAt).toISOString() })
