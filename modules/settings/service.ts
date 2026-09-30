// Business rules as config (P7). Only these keys exist; each has a validated range.
import { and, eq, isNull } from 'drizzle-orm'
import { audit } from '@/lib/audit'
import { assertCan } from '@/lib/auth/permissions'
import { settings } from '@/lib/db/schema'
import type { Actor, Tx } from '@/lib/db/withTenant'

export const RULES = {
  'certificate.min_attendance_pct': { label: 'Minimum attendance for a certificate (%)', min: 1, max: 100, fallback: 80 },
  'discount.manager_approval_above_pct': { label: 'Discounts above this % of the fee need a manager', min: 0, max: 100, fallback: 25 },
  'followup.sla_hours': { label: 'Follow-up reminder window (hours)', min: 1, max: 168, fallback: 2 },
} as const
export type RuleKey = keyof typeof RULES

export type RuleRow = { key: RuleKey; label: string; value: number; min: number; max: number }

export async function listRules(tx: Tx): Promise<RuleRow[]> {
  const rows = await tx.select().from(settings).where(isNull(settings.branchId))
  return (Object.keys(RULES) as RuleKey[]).map((key) => {
    const found = rows.find((r) => r.key === key)
    const r = RULES[key]
    return { key, label: r.label, value: found ? Number(found.value) : r.fallback, min: r.min, max: r.max }
  })
}

export async function updateRule(tx: Tx, actor: Actor, key: string, value: number) {
  assertCan(actor.role, 'update', 'setting')
  const rule = RULES[key as RuleKey]
  if (!rule) throw new Error('Unknown setting')
  if (!Number.isInteger(value) || value < rule.min || value > rule.max) throw new Error(`${rule.label}: enter a whole number from ${rule.min} to ${rule.max}`)
  const [cur] = await tx.select().from(settings).where(and(isNull(settings.branchId), eq(settings.key, key)))
  if (cur) await tx.update(settings).set({ value }).where(eq(settings.id, cur.id))
  else await tx.insert(settings).values({ key, value })
  await audit(tx, actor, { action: 'update', entity: 'setting', entityId: key, before: cur?.value ?? null, after: value })
}
