// Business rules as config (P7). Only these keys exist; each has a validated range.
import { and, eq, isNull } from 'drizzle-orm'
import { audit } from '@/lib/audit'
import { assertCan } from '@/lib/auth/permissions'
import { settings } from '@/lib/db/schema'
import type { Actor, Tx } from '@/lib/db/withTenant'

export const RULES = {
  'certificate.min_attendance_pct': { label: 'Minimum attendance for a certificate (%)', min: 1, max: 100, fallback: 80 },
  'followup.sla_hours': { label: 'Follow-up reminder window (hours)', min: 1, max: 168, fallback: 2 },
  // Overdues: days past the follow-up / installment date before it reaches the branch manager, then head office
  'escalation.lead_manager_days': { label: 'Overdue lead: days before it goes to the branch manager', min: 1, max: 60, fallback: 1 },
  'escalation.lead_head_office_days': { label: 'Overdue lead: days before it goes to head office', min: 1, max: 120, fallback: 3 },
  'escalation.fee_manager_days': { label: 'Overdue fee: days before it goes to the branch manager', min: 1, max: 90, fallback: 7 },
  'escalation.fee_head_office_days': { label: 'Overdue fee: days before it goes to head office', min: 1, max: 180, fallback: 30 },
  // Leads to the RM team (modules/leads/rm.ts): a random call or lead not closed goes by itself on these days, at the hour
  'rm.first_day': { label: 'Lead to the RM team: the day it goes by itself (0 = never by itself)', min: 0, max: 60, fallback: 4 },
  'rm.second_day': { label: 'Lead to the RM team: the day it goes after one hold', min: 1, max: 90, fallback: 7 },
  'rm.last_day': { label: 'Lead to the RM team: the day it goes after the second (last) hold', min: 1, max: 120, fallback: 10 },
  'rm.hour': { label: 'Lead to the RM team: the hour it goes that day (0-23, India time)', min: 0, max: 23, fallback: 12 },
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
  assertCan(actor, 'update', 'setting')
  const rule = RULES[key as RuleKey]
  if (!rule) throw new Error('Unknown setting')
  if (!Number.isInteger(value) || value < rule.min || value > rule.max) throw new Error(`${rule.label}: enter a whole number from ${rule.min} to ${rule.max}`)
  const [cur] = await tx.select().from(settings).where(and(isNull(settings.branchId), eq(settings.key, key)))
  if (cur) await tx.update(settings).set({ value }).where(eq(settings.id, cur.id))
  else await tx.insert(settings).values({ key, value })
  await audit(tx, actor, { action: 'update', entity: 'setting', entityId: key, before: cur?.value ?? null, after: value })
}
