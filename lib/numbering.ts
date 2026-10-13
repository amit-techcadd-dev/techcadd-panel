import { sql } from 'drizzle-orm'
import type { Tx } from './db/withTenant'
import { istParts, yearIST } from './ist'

export type NumberKind = 'ENQ' | 'REG' | 'RCP' | 'CERT'

/** Indian financial year label (by the date in India), e.g. 2026-09-30 -> '2026-27', 2027-02-01 -> '2026-27'. */
export function financialYear(d = new Date()): string {
  const { y, m } = istParts(d)
  const start = m >= 4 ? y : y - 1
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`
}

/**
 * Atomically mints the next sequence value. Must be called inside the same
 * transaction that inserts the record, so a rollback also rolls back the number
 * (keeps receipts gapless).
 */
export async function nextSeq(tx: Tx, branchId: string, kind: NumberKind, period: string): Promise<number> {
  const res = await tx.execute<{ last_value: number }>(sql`
    insert into number_sequences (branch_id, kind, period, last_value)
    values (${branchId}, ${kind}, ${period}, 1)
    on conflict (branch_id, kind, period)
    do update set last_value = number_sequences.last_value + 1
    returning last_value`)
  return res.rows[0].last_value
}

const pad = (n: number, w = 4) => String(n).padStart(w, '0')

export async function nextEnquiryNo(tx: Tx, branchId: string, branchCode: string, d = new Date()) {
  const y = yearIST(d)
  return `ENQ-${branchCode}-${String(y).slice(2)}-${pad(await nextSeq(tx, branchId, 'ENQ', String(y)))}`
}
export async function nextRegNo(tx: Tx, branchId: string, branchCode: string, d = new Date()) {
  const y = yearIST(d)
  return `REG-${y}-${branchCode}-${pad(await nextSeq(tx, branchId, 'REG', String(y)))}`
}
/** The number nextRegNo would mint now, without minting it (two people registering at once: the later one gets the next). */
export async function peekRegNo(tx: Tx, branchId: string, branchCode: string, d = new Date()) {
  const y = yearIST(d)
  const res = await tx.execute<{ last_value: number }>(sql`select last_value from number_sequences where branch_id = ${branchId} and kind = 'REG' and period = ${String(y)}`)
  return `REG-${y}-${branchCode}-${pad((res.rows[0]?.last_value ?? 0) + 1)}`
}
export async function nextReceiptNo(tx: Tx, branchId: string, branchCode: string, d = new Date()) {
  const fy = financialYear(d)
  return `RCP-${branchCode}-${fy}-${pad(await nextSeq(tx, branchId, 'RCP', fy), 5)}`
}
export async function nextCertNo(tx: Tx, branchId: string, certCode: string, d = new Date()) {
  const y = yearIST(d)
  return `CERT-${certCode}-${y}-${pad(await nextSeq(tx, branchId, 'CERT', String(y)))}`
}
