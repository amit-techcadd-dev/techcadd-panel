// The ONLY place money is written (P4). Balance is never stored: it is sum(fee_ledger) via v_fee_balance.
import { and, eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import { audit } from '@/lib/audit'
import { assertCan, can } from '@/lib/auth/permissions'
import { branches, feeLedger, installments, lookups, payments, receipts, registrations, settings } from '@/lib/db/schema'
import type { Actor, Tx } from '@/lib/db/withTenant'
import { nextReceiptNo } from '@/lib/numbering'
import { parseReceiptToken, receiptToken, receiptTokenValid } from '@/lib/receipt-token'
import { withSystem } from '@/lib/db/withTenant'
import type { ListQuery } from '@/lib/list-query'
import { cleanQuery, inRange } from '@/lib/list-query-sql'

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

/**
 * Data migration only (insti.md §11.5): what a student paid BEFORE this system becomes one ADJUSTMENT row,
 * so the ledger starts at the right balance without minting receipts for old payments. Optionally schedules
 * the next installment from the old records.
 */
export async function postOpeningBalance(tx: Tx, actor: Actor, reg: { id: string; branchId: string; totalFee: number }, paidBefore: number, next?: { dueDate: string; amount: number } | null) {
  assertCan(actor, 'create', 'fee')
  if (!Number.isInteger(paidBefore) || paidBefore < 0) throw new Error('Amount paid must be zero or more')
  if (paidBefore > reg.totalFee) throw new Error('Amount paid is more than the total fee')
  if (paidBefore > 0) {
    await tx.insert(feeLedger).values({ branchId: reg.branchId, registrationId: reg.id, entryType: 'adjustment', amount: -paidBefore, note: 'Opening balance: paid before migration', createdBy: actor.userId })
  }
  const remaining = reg.totalFee - paidBefore
  if (next) {
    if (remaining <= 0) throw new Error('Next due given but nothing is left to pay')
    if (next.amount <= 0 || next.amount > remaining) throw new Error('Next due amount must be between 1 and the remaining balance')
    await tx.insert(installments).values({ branchId: reg.branchId, registrationId: reg.id, dueDate: next.dueDate, amount: next.amount })
  }
  return { balance: remaining }
}

export async function recordPayment(tx: Tx, actor: Actor, raw: RecordPaymentInput) {
  assertCan(actor, 'create', 'fee')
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
  if (!can(actor, 'create', 'fee') && !can(actor, 'approve', 'fee')) throw new Error('Forbidden: discount fee')
  const input = discountInput.parse(raw)
  const [reg] = await tx.select().from(registrations).where(eq(registrations.id, input.registrationId)).for('update')
  if (!reg) throw new Error('Registration not found')
  const { balance } = await getBalance(tx, reg.id)
  if (input.amount > balance) throw new Error('Discount is more than the outstanding balance')

  // Rule as config (P7): above N% of the course fee needs a manager.
  const [cfg] = await tx.select().from(settings).where(and(eq(settings.key, 'discount.manager_approval_above_pct')))
  const limitPct = Number(cfg?.value ?? 25)
  const pct = (input.amount / reg.totalFee) * 100
  if (pct > limitPct && !can(actor, 'approve', 'fee')) throw new Error(`Discounts above ${limitPct}% need manager approval`)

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

const FEES_FROM = sql`
    from registrations r
    join persons p on p.id = r.person_id
    join departments d on d.id = r.department_id
    left join courses c on c.id = r.course_id
    join v_fee_balance b on b.registration_id = r.id
    left join lateral (
      select i.due_date, i.amount from installments i
      where i.registration_id = r.id and i.status = 'scheduled' order by i.due_date limit 1
    ) nx on true`

/**
 * Filters (query.f): balance (due|cleared|overdue), status (registration), dept. Date range = next installment due date.
 * Sort: due, balance, paid, total, name, reg, enrolled. Default: dues first, earliest installment first.
 */
function feesWhere(query: ListQuery) {
  const c = cleanQuery(query)
  const parts = [sql`true`]
  if (c.like) parts.push(sql`(p.first_name ilike ${c.like} or p.last_name ilike ${c.like} or trim(p.first_name || ' ' || coalesce(p.last_name, '')) ilike ${c.like} or p.phone ilike ${c.like} or r.reg_no ilike ${c.like})`)
  const bal = c.one(['due', 'cleared', 'overdue'] as const, 'balance')
  if (bal === 'due') parts.push(sql`b.balance > 0`)
  if (bal === 'cleared') parts.push(sql`b.balance <= 0`)
  if (bal === 'overdue') parts.push(sql`b.balance > 0 and nx.due_date < current_date`)
  const status = c.one(['active', 'on_hold', 'discontinued', 'completed'] as const, 'status')
  if (status) parts.push(sql`r.status = ${status}`)
  if (c.id('dept')) parts.push(sql`r.department_id = ${c.id('dept')}`)
  const range = inRange(sql`nx.due_date`, c.from, c.to)
  if (range) parts.push(range)
  return { c, where: sql.join(parts, sql` and `) }
}

const FEE_SORTS: Record<string, string> = {
  due: 'nx.due_date', balance: 'b.balance', paid: 'b.paid', total: '(b.charged - b.discounted)',
  name: "lower(trim(p.first_name || ' ' || coalesce(p.last_name, '')))", reg: 'r.reg_no', enrolled: 'r.enrollment_date',
}

export async function listFees(tx: Tx, actor: Actor, opts: { q?: string; limit?: number; offset?: number; query?: ListQuery } = {}): Promise<FeeRow[]> {
  assertCan(actor, 'read', 'fee')
  const { c, where } = feesWhere({ ...opts.query, q: opts.query?.q ?? opts.q })
  const order = FEE_SORTS[c.sort]
    ? sql.raw(`${FEE_SORTS[c.sort]} ${c.dir} nulls last, r.created_at desc`)
    : sql`(b.balance > 0) desc, nx.due_date nulls last, r.created_at desc`
  const res = await tx.execute<{
    registration_id: string; reg_no: string; name: string; phone: string; course: string; status: string
    charged: number; discounted: number; paid: number; balance: number
    next_due: string | null; next_due_amount: number | null; days_overdue: number | null
  }>(sql`
    select r.id as registration_id, r.reg_no, trim(p.first_name || ' ' || coalesce(p.last_name, '')) as name, p.phone,
      coalesce(c.title, r.custom_course_title, d.name) as course, r.status,
      b.charged, b.discounted, b.paid, b.balance,
      nx.due_date::text as next_due, nx.amount as next_due_amount, greatest(current_date - nx.due_date, 0) as days_overdue
    ${FEES_FROM}
    where ${where}
    order by ${order}
    limit ${opts.limit ?? 100} offset ${opts.offset ?? 0}`)
  return res.rows.map((r) => ({
    registrationId: r.registration_id, regNo: r.reg_no, name: r.name, phone: r.phone, course: r.course, status: r.status,
    charged: r.charged, discounted: r.discounted, paid: r.paid, balance: r.balance,
    nextDue: r.next_due, nextDueAmount: r.next_due_amount, daysOverdue: Number(r.days_overdue ?? 0),
  }))
}

export async function listReceipts(tx: Tx, actor: Actor, registrationId: string) {
  assertCan(actor, 'read', 'receipt')
  return tx
    .select({ receiptNo: receipts.receiptNo, amount: payments.amount, paidAt: payments.paidAt, mode: lookups.value, txnRef: payments.txnRef })
    .from(receipts)
    .innerJoin(payments, eq(payments.id, receipts.paymentId))
    .innerJoin(lookups, eq(lookups.id, payments.modeId))
    .where(eq(payments.registrationId, registrationId))
    .orderBy(payments.paidAt)
}

export type ReceiptView = {
  receiptNo: string; token: string; paidAt: string; amount: number; mode: string; txnRef: string | null
  studentName: string; phone: string; regNo: string; course: string
  branchName: string; branchAddress: string | null; branchPhone: string | null; gstin: string | null
  charged: number; discounted: number; paidToDate: number; balanceAfter: number; receivedBy: string | null
}

/** Everything printed on a receipt. Balances are as at the moment of THIS payment (ledger rows up to and including it). */
export async function getReceipt(tx: Tx, actor: Actor, receiptNo: string): Promise<ReceiptView> {
  assertCan(actor, 'read', 'receipt')
  const res = await tx.execute<{
    receipt_no: string; payment_id: string; amount: number; paid_at: string; mode: string; txn_ref: string | null
    name: string; phone: string; reg_no: string; course: string
    bname: string; baddr: string | null; bphone: string | null; gstin: string | null; received_by: string | null
    charged: number; discounted: number; paid_to_date: number; balance_after: number
  }>(sql`
    select rc.receipt_no, pay.id as payment_id, pay.amount, pay.paid_at::text, m.value as mode, pay.txn_ref,
      trim(p.first_name || ' ' || coalesce(p.last_name, '')) as name, p.phone, r.reg_no, coalesce(c.title, r.custom_course_title, d.name) as course,
      b.name as bname, b.address as baddr, b.phone as bphone, b.gstin, u.name as received_by,
      coalesce(sum(l.amount) filter (where l.entry_type = 'charge'), 0)::int as charged,
      coalesce(-sum(l.amount) filter (where l.entry_type = 'discount'), 0)::int as discounted,
      coalesce(-sum(l.amount) filter (where l.entry_type in ('payment', 'adjustment')), 0)::int as paid_to_date,
      coalesce(sum(l.amount), 0)::int as balance_after
    from receipts rc
    join payments pay on pay.id = rc.payment_id
    join lookups m on m.id = pay.mode_id
    join registrations r on r.id = pay.registration_id
    join persons p on p.id = r.person_id
    join departments d on d.id = r.department_id
    left join courses c on c.id = r.course_id
    join branches b on b.id = rc.branch_id
    left join users u on u.id = pay.received_by
    join fee_ledger pl on pl.ref_id = pay.id and pl.entry_type = 'payment'
    join fee_ledger l on l.registration_id = r.id and l.seq <= pl.seq
    where rc.receipt_no = ${receiptNo}
    group by rc.receipt_no, pay.id, pay.amount, pay.paid_at, m.value, pay.txn_ref, p.first_name, p.last_name, p.phone, r.reg_no, c.title, r.custom_course_title, d.name, b.name, b.address, b.phone, b.gstin, u.name`);
  const r = res.rows[0];
  if (!r) throw new Error('Receipt not found');
  return {
    receiptNo: r.receipt_no, token: receiptToken(r.receipt_no, r.payment_id, r.amount), paidAt: r.paid_at, amount: r.amount, mode: r.mode, txnRef: r.txn_ref,
    studentName: r.name, phone: r.phone, regNo: r.reg_no, course: r.course,
    branchName: r.bname, branchAddress: r.baddr, branchPhone: r.bphone, gstin: r.gstin,
    charged: r.charged, discounted: r.discounted, paidToDate: r.paid_to_date, balanceAfter: r.balance_after, receivedBy: r.received_by,
  };
}

export type ReceiptCheck = { valid: false } | { valid: true; receiptNo: string; amount: number; paidAt: string; mode: string; branch: string };

/** Public: confirms a QR token is genuine. Reveals amount/date/branch only - no student identity. */
export const verifyReceipt = (token: string): Promise<ReceiptCheck> => withSystem((tx) => verifyReceiptIn(tx, token));

export async function verifyReceiptIn(tx: Tx, token: string): Promise<ReceiptCheck> {
  const t = parseReceiptToken(token);
  if (!t) return { valid: false } as const;
  const res = await tx.execute<{ payment_id: string; amount: number; paid_at: string; mode: string; branch: string }>(sql`
    select pay.id as payment_id, pay.amount, pay.paid_at::text, m.value as mode, b.name as branch
    from receipts rc join payments pay on pay.id = rc.payment_id join lookups m on m.id = pay.mode_id join branches b on b.id = rc.branch_id
    where rc.receipt_no = ${t.receiptNo}`);
  const r = res.rows[0];
  if (!r || !receiptTokenValid(t.receiptNo, r.payment_id, r.amount, t.mac)) return { valid: false } as const;
  return { valid: true, receiptNo: t.receiptNo, amount: r.amount, paidAt: r.paid_at, mode: r.mode, branch: r.branch } as const;
}

export async function listFeesPage(tx: Tx, actor: Actor, opts: { q?: string; limit?: number; offset?: number; query?: ListQuery } = {}): Promise<{ rows: FeeRow[]; total: number }> {
  const rows = await listFees(tx, actor, opts)
  const { where } = feesWhere({ ...opts.query, q: opts.query?.q ?? opts.q })
  const [{ n }] = (await tx.execute<{ n: number }>(sql`select count(*)::int as n ${FEES_FROM} where ${where}`)).rows
  return { rows, total: n }
}
