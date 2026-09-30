// Fee reminders: generate (idempotent) -> queue in the outbox -> deliver through a provider.
import { asc, eq, sql } from 'drizzle-orm'
import { assertCan } from '@/lib/auth/permissions'
import { notifications } from '@/lib/db/schema'
import type { Actor, Tx } from '@/lib/db/withTenant'
import type { Channel, Provider } from '@/lib/notify/providers'

/** Days relative to the due date at which a reminder goes out. Negative = before due. */
export const REMINDER_STAGES = [
  { key: 'due_in_2', offset: -2, template: 'fee_due_soon' },
  { key: 'due_today', offset: 0, template: 'fee_due_today' },
  { key: 'overdue_3', offset: 3, template: 'fee_overdue' },
  { key: 'overdue_7', offset: 7, template: 'fee_overdue' },
  { key: 'overdue_15', offset: 15, template: 'fee_overdue' },
] as const

const inr = (paise: number) => '₹' + (paise / 100).toLocaleString('en-IN')
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })

export function reminderText(stage: (typeof REMINDER_STAGES)[number]['key'], v: { name: string; amount: number; dueDate: string; regNo: string; branch: string }) {
  const who = `Dear ${v.name.split(' ')[0]}`
  const what = `${inr(v.amount)} installment for ${v.regNo}`
  if (stage === 'due_in_2') return `${who}, your ${what} is due on ${fmtDate(v.dueDate)}. - Techcadd ${v.branch}`
  if (stage === 'due_today') return `${who}, your ${what} is due today. Please pay at the office. - Techcadd ${v.branch}`
  return `${who}, your ${what} was due on ${fmtDate(v.dueDate)} and is overdue. Please pay at the earliest. - Techcadd ${v.branch}`
}

/**
 * Queues the reminders that are due today. Safe to run any number of times a day: each
 * (installment, stage, channel) has a unique dedupe key, so nothing is ever queued twice.
 * Skips students who are on hold / discontinued and installments already paid.
 */
export async function generateFeeReminders(tx: Tx, channel: Channel, today = new Date().toISOString().slice(0, 10)) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) throw new Error('today must be YYYY-MM-DD') // it is spliced into SQL below
  const wanted = REMINDER_STAGES.map((s) => `(${s.offset}, '${s.key}', '${s.template}')`).join(',')
  const res = await tx.execute<{
    inst_id: string; branch_id: string; person_id: string; registration_id: string; amount: number; due_date: string
    name: string; phone: string; email: string | null; reg_no: string; branch: string; stage: string; template: string
  }>(sql.raw(`
    select i.id as inst_id, i.branch_id, r.person_id, r.id as registration_id, i.amount, i.due_date::text,
      trim(p.first_name || ' ' || coalesce(p.last_name, '')) as name, p.phone, p.email, r.reg_no, b.name as branch, s.key as stage, s.template
    from installments i
    join registrations r on r.id = i.registration_id and r.status = 'active'
    join persons p on p.id = r.person_id
    join branches b on b.id = i.branch_id
    join (values ${wanted}) as s(off, key, template) on (DATE '${today}' - i.due_date) = s.off
    where i.status = 'scheduled'`))

  let queued = 0
  for (const r of res.rows) {
    const to = channel === 'email' ? r.email : r.phone
    if (!to) continue
    const body = reminderText(r.stage as never, { name: r.name, amount: r.amount, dueDate: r.due_date, regNo: r.reg_no, branch: r.branch })
    const inserted = await tx
      .insert(notifications)
      .values({ branchId: r.branch_id, personId: r.person_id, registrationId: r.registration_id, channel, template: r.template, toAddress: to, body, dedupeKey: `fee:${r.inst_id}:${r.stage}:${channel}` })
      .onConflictDoNothing({ target: notifications.dedupeKey })
      .returning({ id: notifications.id })
    queued += inserted.length
  }
  return { considered: res.rows.length, queued }
}

/** Delivers queued messages. No provider for a channel => they simply stay queued. Retryable failures stay queued (max 3 tries). */
export async function dispatchQueued(tx: Tx, providerFor: (c: Channel) => Provider | null, limit = 100) {
  const rows = await tx.select().from(notifications).where(eq(notifications.status, 'queued')).orderBy(asc(notifications.createdAt)).limit(limit).for('update', { skipLocked: true })
  const out = { sent: 0, failed: 0, waiting: 0 }
  for (const n of rows) {
    const provider = providerFor(n.channel)
    if (!provider) { out.waiting++; continue }
    const r = await provider.send({ channel: n.channel, to: n.toAddress, body: n.body, template: n.template }).catch((e) => ({ ok: false as const, error: String(e), retryable: true }))
    if (r.ok) {
      await tx.update(notifications).set({ status: 'sent', sentAt: new Date(), providerRef: r.ref ?? null, error: null }).where(eq(notifications.id, n.id))
      out.sent++
    } else {
      const tries = Number((n.error ?? '').match(/^\[(\d+)\]/)?.[1] ?? 0) + 1
      const giveUp = !r.retryable || tries >= 3
      await tx.update(notifications).set({ status: giveUp ? 'failed' : 'queued', error: `[${tries}] ${r.error}` }).where(eq(notifications.id, n.id))
      if (giveUp) out.failed++
      else out.waiting++
    }
  }
  return out
}

export type NotificationLog = { counts: { queued: number; sent: number; failed: number }; rows: { id: string; channel: string; template: string; to: string; body: string; status: string; error: string | null; createdAt: string; sentAt: string | null }[] }

export async function listNotifications(tx: Tx, actor: Actor, limit = 30): Promise<NotificationLog> {
  assertCan(actor.role, 'read', 'report')
  const res = await tx.execute<{ id: string; channel: string; template: string; to_address: string; body: string; status: string; error: string | null; created_at: string; sent_at: string | null }>(sql`
    select id, channel, template, to_address, body, status, error, created_at::text, sent_at::text
    from notifications order by created_at desc limit ${limit}`)
  const [c] = (await tx.execute<{ queued: number; sent: number; failed: number }>(sql`
    select count(*) filter (where status = 'queued')::int as queued, count(*) filter (where status = 'sent')::int as sent, count(*) filter (where status = 'failed')::int as failed from notifications`)).rows
  return { counts: { queued: c.queued, sent: c.sent, failed: c.failed }, rows: res.rows.map((r) => ({ id: r.id, channel: r.channel, template: r.template, to: r.to_address, body: r.body, status: r.status, error: r.error, createdAt: r.created_at, sentAt: r.sent_at })) }
}
