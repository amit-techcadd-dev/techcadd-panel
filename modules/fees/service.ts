// The ONLY place money is written (P4). Balance is never stored: it is sum(fee_ledger) via v_fee_balance.
import { and, eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import { audit } from '@/lib/audit'
import { assertCan, can } from '@/lib/auth/permissions'
import { branches, feeLedger, installments, lookups, payments, receipts, registrations, settings } from '@/lib/db/schema'
import type { Actor, Tx } from '@/lib/db/withTenant'
import { nextReceiptNo } from '@/lib/numbering'

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const paise = z.number().int().positive()

export const recordPaymentInput = z.object({
  registrationId: z.string().uuid(),
  amount: paise,
  modeId: z.string().uuid(),
  txnRef: z.string().trim().max(100).optional().nullable(),
  nextInstallmentDate: isoDate.optional().nullable(),
  nextInstallmentAmount: paise.optional().nullable(),
})
export type RecordPaymentInput = z.infer<typeof recordPaymentInput>

export const discountInput = z.object({
  registrationId: z.string().uuid(),
  amount: paise,
  reason: z.string().trim().min(3, 'A reason is required').max(300),
})
export type DiscountInput = z.infer<typeof discountInput>

export type FeeBalance = { charged: number; discounted: number; paid: number; balance: number }

export async function getBalance(tx: Tx, registrationId: string): Promise<FeeBalance> {
  const res = await tx.execute<{ charged: number; discounted: number; paid: number; balance: number }>(
    sql`select charged, discounted, paid, balance from v_fee_balance where registration_id = ${registrationId}`,
  )
  if (!res.rows[0]) throw new Error('Registration not found')
  return res.rows[0]
}

/** Called by createRegistration in the same transaction: the fee becomes a CHARGE row. */
export async function postCharge(tx: Tx, actor: Actor, reg: { id: string; branchId: string; totalFee: number }) {
  await tx.insert(feeLedger).values({ branchId: reg.branchId, registrationId: reg.id, entryType: 'charge', amount: reg.totalFee, note: 'Course fee', createdBy: actor.userId })
}

export async function recordPayment(tx: Tx, actor: Actor, raw: RecordPaymentInput) {
  assertCan(actor.role, 'create', 'fee')
  const input = recordPaymentInput.parse(raw)
  const [reg] = await tx.select().from(registrations).where(eq(registrations.id, input.registrationId)).for('update')
  if (!reg) throw new Error('Registration not found')
  const [mode] = await tx.select().from(lookups).where(and(eq(lookups.id, input.modeId), eq(lookups.kind, 'payment_mode')))
  if (!mode) throw new Error('Invalid payment mode')

  const { balance } = await getBalance(tx, reg.id)
  if (balance <= 0) throw new Error('Nothing is due on this registration')
  if (input.amount > balance) throw new Error('Amount is more than the outstanding balance')

  const remaining = balance - input.amount
  if (remaining > 0) {
    // fildes.md: next installment date + amount are mandatory whenever a balance is left.
    if (!input.nextInstallmentDate || !input.nextInstallmentAmount) throw new Error('Next installment date and amount are mandatory')
    if (input.nextInstallmentAmount > remaining) throw new Error('Next installment cannot exceed the remaining balance')
  }

  const [branch] = await tx.select().from(branches).where(eq(branches.id, reg.branchId))
  const [pay] = await tx
    .insert(payments)
    .values({ branchId: reg.branchId, registrationId: reg.id, amount: input.amount, modeId: input.modeId, txnRef: input.txnRef, receivedBy: actor.userId })
    .returning()
  await tx.insert(feeLedger).values({ branchId: reg.branchId, registrationId: reg.id, entryType: 'payment', amount: -input.amount, refId: pay.id, note: mode.value, createdBy: actor.userId })
  const receiptNo = await nextReceiptNo(tx, reg.branchId, branch.code)
  const [receipt] = await tx.insert(receipts).values({ receiptNo, branchId: reg.branchId, paymentId: pay.id }).returning()

  // The payment settles whatever was scheduled; the next one (if any) replaces it.
  await tx.update(installments).set({ status: 'paid' }).where(and(eq(installments.registrationId, reg.id), eq(installments.status, 'scheduled')))
  if (remaining > 0) {
    await tx.insert(installments).values({ branchId: reg.branchId, registrationId: reg.id, dueDate: input.nextInstallmentDate!, amount: input.nextInstallmentAmount! })
  }
  await audit(tx, actor, { action: 'create', entity: 'payment', entityId: pay.id, after: { receiptNo, amount: input.amount, registrationId: reg.id } })
  return { payment: pay, receipt, balanceAfter: remaining }
}

export async function applyDiscount(tx: Tx, actor: Actor, raw: DiscountInput) {
  // Accountants may grant small discounts; managers approve larger ones.
  if (!can(actor.role, 'create', 'fee') && !can(actor.role, 'approve', 'fee')) throw new Error('Forbidden: discount fee')
  const input = discountInput.parse(raw)
  const [reg] = await tx.select().from(registrations).where(eq(registrations.id, input.registrationId)).for('update')
  if (!reg) throw new Error('Registration not found')
  const { balance } = await getBalance(tx, reg.id)
  if (input.amount > balance) throw new Error('Discount is more than the outstanding balance')

  // Rule as config (P7): above N% of the course fee needs a manager.
  const [cfg] = await tx.select().from(settings).where(and(eq(settings.key, 'discount.manager_approval_above_pct')))
  const limitPct = Number(cfg?.value ?? 25)
  const pct = (input.amount / reg.totalFee) * 100
  if (pct > limitPct && !can(actor.role, 'approve', 'fee')) throw new Error(`Discounts above ${limitPct}% need manager approval`)

  await tx.insert(feeLedger).values({ branchId: reg.branchId, registrationId: reg.id, entryType: 'discount', amount: -input.amount, note: input.reason, createdBy: actor.userId })
  await audit(tx, actor, { action: 'discount', entity: 'registration', entityId: reg.id, after: { amount: input.amount, pct: Math.round(pct * 10) / 10, reason: input.reason } })
  return getBalance(tx, reg.id)
}

export type FeeRow = {
  registrationId: string
  regNo: string
  name: string
  phone: string
  course: string
  status: string
  charged: number
  discounted: number
  paid: number
  balance: number
  nextDue: string | null
  nextDueAmount: number | null
  daysOverdue: number
}

export async function listFees(tx: Tx, actor: Actor, opts: { q?: string; limit?: number } = {}): Promise<FeeRow[]> {
  assertCan(actor.role, 'read', 'fee')
  const q = opts.q?.trim()
  const like = q ? `%${q}%` : null
  const res = await tx.execute<{
    registration_id: string; reg_no: string; name: string; phone: string; course: string; status: string
    charged: number; discounted: number; paid: number; balance: number
    next_due: string | null; next_due_amount: number | null; days_overdue: number | null
  }>(sql`
    select r.id as registration_id, r.reg_no, trim(p.first_name || ' ' || coalesce(p.last_name, '')) as name, p.phone,
      coalesce(c.title, d.name) as course, r.status,
      b.charged, b.discounted, b.paid, b.balance,
      nx.due_date::text as next_due, nx.amount as next_due_amount, greatest(current_date - nx.due_date, 0) as days_overdue
    from registrations r
    join persons p on p.id = r.person_id
    join departments d on d.id = r.department_id
    left join courses c on c.id = r.course_id
    join v_fee_balance b on b.registration_id = r.id
    left join lateral (
      select i.due_date, i.amount from installments i
      where i.registration_id = r.id and i.status = 'scheduled' order by i.due_date limit 1
    ) nx on true
    where (${like}::text is null or p.first_name ilike ${like} or p.last_name ilike ${like} or p.phone ilike ${like} or r.reg_no ilike ${like})
    order by (b.balance > 0) desc, nx.due_date nulls last, r.created_at desc
    limit ${opts.limit ?? 100}`)
  return res.rows.map((r) => ({
    registrationId: r.registration_id, regNo: r.reg_no, name: r.name, phone: r.phone, course: r.course, status: r.status,
    charged: r.charged, discounted: r.discounted, paid: r.paid, balance: r.balance,
    nextDue: r.next_due, nextDueAmount: r.next_due_amount, daysOverdue: Number(r.days_overdue ?? 0),
  }))
}

export async function listReceipts(tx: Tx, actor: Actor, registrationId: string) {
  assertCan(actor.role, 'read', 'receipt')
  return tx
    .select({ receiptNo: receipts.receiptNo, amount: payments.amount, paidAt: payments.paidAt, mode: lookups.value, txnRef: payments.txnRef })
    .from(receipts)
    .innerJoin(payments, eq(payments.id, receipts.paymentId))
    .innerJoin(lookups, eq(lookups.id, payments.modeId))
    .where(eq(payments.registrationId, registrationId))
    .orderBy(payments.paidAt)
}
