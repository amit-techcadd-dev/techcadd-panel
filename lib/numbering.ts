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
// ---- registration numbers: each branch may have its own format (head office sets it in Branches) ---------------
// Tokens: {n} the running number as is (TCD/4002/{n} -> TCD/4002/2586), {nnnn} the same padded to 4 digits,
// {yyyy} / {yy} the year (the count then starts again each year), {code} the branch code. No format: the default.
export const REG_DEFAULT_FORMAT = 'REG-{yyyy}-{code}-{nnnn}'
const NUM = /\{n(nnn)?\}/g

/** What is wrong with a format, or null. */
export function regFormatProblem(f: string): string | null {
  if (f.length > 40) return 'At most 40 characters'
  if ((f.match(NUM) ?? []).length !== 1) return 'Put the running number in it once: {n} (as is) or {nnnn} (4 digits)'
  const rest = f.replace(/\{(n|nnnn|yyyy|yy|code)\}/g, '')
  if (/[{}]/.test(rest)) return 'Unknown {…} part: use {n}, {nnnn}, {yyyy}, {yy} or {code}'
  if (!/^[A-Za-z0-9/._ -]*$/.test(rest)) return 'Use letters, digits and / - _ . only'
  return null
}
const yearly = (f: string) => /\{yy(yy)?\}/.test(f)
export const regPeriod = (f: string, d = new Date()) => (yearly(f) ? String(yearIST(d)) : 'ALL')
export function renderRegNo(f: string, code: string, n: number, d = new Date()) {
  const y = String(yearIST(d))
  return f.replace('{yyyy}', y).replace('{yy}', y.slice(2)).replace('{code}', code).replace(NUM, (m) => (m === '{nnnn}' ? pad(n) : String(n)))
}
/** The running number inside a registration number of this format (null: not of this format). */
export function regNumberOf(f: string, code: string, regNo: string, d = new Date()): number | null {
  const y = String(yearIST(d))
  const esc = (x: string) => x.replace(/[.*+?^$()|[\]\\/]/g, '\\$&')
  const re = new RegExp('^' + esc(f).replace(/\\?\{yyyy\\?\}/, y).replace(/\\?\{yy\\?\}/, y.slice(2)).replace(/\\?\{code\\?\}/, esc(code)).replace(/\\?\{n(nnn)?\\?\}/, '(\\d+)') + '$')
  const m = re.exec(regNo)
  return m ? Number(m[1]) : null
}
async function regFormatOf(tx: Tx, branchId: string) {
  const [b] = (await tx.execute<{ reg_format: string | null }>(sql`select reg_format from branches where id = ${branchId}`)).rows
  return b?.reg_format || REG_DEFAULT_FORMAT
}
const regTaken = async (tx: Tx, regNo: string) =>
  !!(await tx.execute(sql`select 1 from registrations where reg_no = ${regNo} limit 1`)).rows.length

/** Mints the branch's next registration number; a number already used (e.g. brought over from the old records) is skipped. */
export async function nextRegNo(tx: Tx, branchId: string, branchCode: string, d = new Date()) {
  const f = await regFormatOf(tx, branchId)
  for (let i = 0; i < 5000; i++) {
    const no = renderRegNo(f, branchCode, await nextSeq(tx, branchId, 'REG', regPeriod(f, d)), d)
    if (!(await regTaken(tx, no))) return no
  }
  throw new Error('No free registration number: check the branch number format')
}
/** The number nextRegNo would mint now, without minting it (two people registering at once: the later one gets the next). */
export async function peekRegNo(tx: Tx, branchId: string, branchCode: string, d = new Date()) {
  const f = await regFormatOf(tx, branchId)
  const res = await tx.execute<{ last_value: number }>(sql`select last_value from number_sequences where branch_id = ${branchId} and kind = 'REG' and period = ${regPeriod(f, d)}`)
  let n = (res.rows[0]?.last_value ?? 0) + 1
  for (let i = 0; i < 5000 && (await regTaken(tx, renderRegNo(f, branchCode, n, d))); i++) n++
  return renderRegNo(f, branchCode, n, d)
}
/** Sets the branch's counter so the next number is `next` (never below a number already used in this format). */
export async function setRegCounter(tx: Tx, branchId: string, branchCode: string, next: number | null, d = new Date()) {
  const f = await regFormatOf(tx, branchId)
  const used = (await tx.execute<{ reg_no: string }>(sql`select reg_no from registrations where branch_id = ${branchId}`)).rows
    .map((r) => regNumberOf(f, branchCode, r.reg_no, d)).filter((n): n is number => n !== null)
  const highest = used.length ? Math.max(...used) : 0
  const last = Math.max(highest, (next ?? highest + 1) - 1)
  await tx.execute(sql`insert into number_sequences (branch_id, kind, period, last_value) values (${branchId}, 'REG', ${regPeriod(f, d)}, ${last})
    on conflict (branch_id, kind, period) do update set last_value = ${last}`)
  return { next: last + 1, highest }
}
export async function nextReceiptNo(tx: Tx, branchId: string, branchCode: string, d = new Date()) {
  const fy = financialYear(d)
  return `RCP-${branchCode}-${fy}-${pad(await nextSeq(tx, branchId, 'RCP', fy), 5)}`
}
export async function nextCertNo(tx: Tx, branchId: string, certCode: string, d = new Date()) {
  const y = yearIST(d)
  return `CERT-${certCode}-${y}-${pad(await nextSeq(tx, branchId, 'CERT', String(y)))}`
}
