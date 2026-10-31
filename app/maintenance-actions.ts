'use server'
// Maintenance mode (Settings → Maintenance): head office switches the whole panel to its maintenance page and back.
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { getActor } from '@/lib/auth/current'
import { can } from '@/lib/auth/permissions'
import { getConfig, saveConfig } from '@/lib/config/store'
import { withTenant } from '@/lib/db/withTenant'
import { audit } from '@/lib/audit'
import { forgetMaintenance } from '@/lib/maintenance'

const input = z.object({
  on: z.boolean(),
  message: z.string().trim().min(5, 'Write a short message for the people who see the page').max(500),
  until: z.string().datetime({ offset: true }).nullable().optional(),
})

export async function saveMaintenanceAction(raw: z.input<typeof input>): Promise<{ ok: true } | { ok: false; error: string }> {
  const { actor, session } = await getActor()
  if (actor.role !== 'super_admin' || !can(actor, 'maintenance', 'setting')) return { ok: false, error: 'Only head office can switch maintenance mode' }
  const v = input.safeParse(raw)
  if (!v.success) return { ok: false, error: v.error.issues[0]?.message ?? 'Check the details' }
  const cur = (await getConfig('maintenance')).config
  const startedNow = v.data.on && !cur.on
  await saveConfig('maintenance', {
    on: v.data.on, message: v.data.message, until: v.data.until ?? null,
    startedAt: v.data.on ? (startedNow ? new Date().toISOString() : cur.startedAt) : null, startedBy: v.data.on ? (startedNow ? session.name : cur.startedBy) : null,
  }, {}, actor.userId)
  forgetMaintenance()
  await withTenant(actor, (tx) => audit(tx, actor, { action: v.data.on ? (startedNow ? 'maintenance_on' : 'maintenance_update') : 'maintenance_off', entity: 'setting', after: { message: v.data.message, until: v.data.until ?? null } }))
  revalidatePath('/', 'layout')
  return { ok: true }
}
