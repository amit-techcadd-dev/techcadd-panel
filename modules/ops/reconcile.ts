// Nightly money check (insti.md §10.4). Read-only: it never repairs anything, it only reports.
// Every rule here should be impossible to break through the app; a problem means a bug or a manual DB edit.
// Each problem names where it is (branch, student, receipt, amount, day) so the Money Check page can show it.
import { sql } from 'drizzle-orm'
import type { Tx } from '@/lib/db/withTenant'
import { withHashJoins } from '@/lib/db/hash-joins'

export type Problem = {
  branch: string; check: string; detail: string
  /** the student it is about, when it is about one */
  registrationId?: string | null; regNo?: string | null; student?: string | null
  receiptNo?: string | null
  /** paise */
  amount?: number | null
  /** YYYY-MM-DD: the payment's day */
  date?: string | null
}
export type ReconcileResult = { branches: number; payments: number; problems: Problem[] }

const rupees = (paise: number | string) => `₹${(Number(paise) / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`

export async function reconcile(tx: Tx): Promise<ReconcileResult> {
  // Whole-table checks: read each table once (hash joins). Under row security the planner guesses a few dozen rows where
  // there are thousands and would otherwise loop row by row; on live the page never finished.
  return withHashJoins(tx, () => checks(tx))
}

async function checks(tx: Tx): Promise<ReconcileResult> {
  const rows = async <T>(q: ReturnType<typeof sql>) => (await tx.execute<T & Record<string, unknown>>(q)).rows
  const problems: Problem[] = []
  const add = (p: Problem) => problems.push(p)

  // 1. Payments table and ledger agree, per branch.
  for (const r of await rows<{ code: string; paid: string; ledger: string }>(sql`
    select b.code,
      (select coalesce(sum(p.amount), 0) from payments p where p.branch_id = b.id)::text as paid,
      (select coalesce(-sum(l.amount), 0) from fee_ledger l where l.branch_id = b.id and l.entry_type = 'payment')::text as ledger
    from branches b`)) {
    if (r.paid !== r.ledger) add({ branch: r.code, check: 'payments = ledger', detail: `payments ${rupees(r.paid)}, ledger payment rows ${rupees(r.ledger)} (difference ${rupees(Number(r.paid) - Number(r.ledger))})`, amount: Number(r.paid) - Number(r.ledger) })
  }

  // 2. Every payment has exactly one ledger row (same amount) and one receipt; no orphan ledger payment rows.
  type Row2 = { code: string; id: string; issue: string; reg_id: string | null; reg_no: string | null; student: string | null; receipt_no: string | null; amount: number | null; day: string | null; note: string | null }
  for (const r of await rows<Row2>(sql`
    with
      -- each payment against its ledger payment rows, read once and grouped (no lookup per payment)
      lp as (
        select p.id, count(l.id) filter (where l.amount = -p.amount) as matching, string_agg((l.amount / 100.0)::text, ', ') as note
        from payments p left join fee_ledger l on l.ref_id = p.id and l.entry_type = 'payment'
        group by p.id),
      rv as (
        select v.payment_id as id, count(l.id) filter (where l.amount = p.amount) as matching
        from payment_reversals v join payments p on p.id = v.payment_id
        left join fee_ledger l on l.ref_id = v.payment_id and l.entry_type = 'refund'
        group by v.payment_id),
      x as (
      select p.branch_id, p.id, 'payment has no matching ledger row' as issue, p.registration_id, p.amount, p.paid_at, lp.note
        from payments p join lp on lp.id = p.id where lp.matching <> 1
      union all
      select p.branch_id, p.id, 'payment has no receipt', p.registration_id, p.amount, p.paid_at, null
        from payments p left join receipts r on r.payment_id = p.id where r.id is null
      union all
      select v.branch_id, p.id, 'reversed payment has no matching refund ledger row', p.registration_id, p.amount, p.paid_at, null
        from payment_reversals v join payments p on p.id = v.payment_id join rv on rv.id = v.payment_id where rv.matching <> 1
      union all
      select l.branch_id, l.id, 'ledger payment row has no payment', l.registration_id, -l.amount, l.created_at, l.note
        from fee_ledger l left join payments p on p.id = l.ref_id
        where l.entry_type = 'payment' and p.id is null
    )
    select b.code, x.id::text as id, x.issue, g.id::text as reg_id, g.reg_no, trim(pe.first_name || ' ' || coalesce(pe.last_name, '')) as student,
      rc.receipt_no, x.amount, (x.paid_at at time zone 'Asia/Kolkata')::date::text as day, x.note
    from x join branches b on b.id = x.branch_id
    left join receipts rc on rc.payment_id = x.id
    left join registrations g on g.id = x.registration_id left join persons pe on pe.id = g.person_id
    order by b.code, x.paid_at`)) {
    const extra = r.issue === 'payment has no matching ledger row' ? (r.note ? `; ledger has ${r.note.split(', ').map((n) => rupees(Math.round(Number(n) * 100))).join(', ')}` : '; no ledger row at all') : r.note ? `; note: ${r.note}` : ''
    add({ branch: r.code, check: r.issue, detail: `${r.id}${r.amount != null ? ` · ${rupees(r.amount)}` : ''}${extra}`, registrationId: r.reg_id, regNo: r.reg_no, student: r.student, receiptNo: r.receipt_no, amount: r.amount, date: r.day })
  }

  // 3. Receipt numbers are gapless: per branch and financial year, count = highest number = sequence counter.
  for (const r of await rows<{ code: string; branch_id: string; period: string; n: number; top: number; seq: number | null }>(sql`
    select b.code, x.branch_id::text as branch_id, x.period, x.n, x.top, s.last_value as seq
    from (
      select branch_id, substring(receipt_no from '(\\d{4}-\\d{2})-\\d+$') as period, count(*)::int as n,
             max(substring(receipt_no from '(\\d+)$')::int) as top
      from receipts group by 1, 2
    ) x
    join branches b on b.id = x.branch_id
    left join number_sequences s on s.branch_id = x.branch_id and s.kind = 'RCP' and s.period = x.period`)) {
    if (r.n === r.top && r.seq === r.top) continue
    // only for a year that does not add up: which numbers are missing. One pass (the year's numbers read once, then
    // matched against 1..highest), not a search of the receipts for every number: that never finished on live data.
    const [m] = await rows<{ missing: string | null; count: number }>(sql`
      with have as (select distinct substring(r2.receipt_no from '(\\d+)$')::int as n from receipts r2
          where r2.branch_id = ${r.branch_id}::uuid and r2.receipt_no like ${'%' + r.period + '-%'}),
        gap as (select g from generate_series(1, least(${r.top}::int, 200000)) g left join have on have.n = g where have.n is null)
      select (select string_agg(g::text, ', ' order by g) from (select g from gap order by g limit 30) f) as missing, (select count(*)::int from gap) as count`)
    const list = m?.missing ? m.missing.split(', ') : []
    const gaps = list.length ? `; missing no. ${list.join(', ')}${m.count > list.length ? ` … (${m.count} in all)` : ''}` : ''
    add({ branch: r.code, check: 'receipt numbers gapless', detail: `${r.period}: ${r.n} receipts, highest no. ${r.top}, counter ${r.seq ?? 'missing'}${gaps}` })
  }

  // 4. The registration's total fee (after discounts) equals the ledger's charges less its discounts.
  for (const r of await rows<{ code: string; id: string; reg_no: string; student: string; fee: number; charged: string; day: string }>(sql`
    with c as (select l.registration_id, sum(l.amount) as charged from fee_ledger l where l.entry_type in ('charge', 'discount') group by 1)
    select b.code, g.id::text as id, g.reg_no, trim(pe.first_name || ' ' || coalesce(pe.last_name, '')) as student, g.total_fee as fee, g.enrollment_date::text as day,
      coalesce(c.charged, 0)::text as charged
    from registrations g join branches b on b.id = g.branch_id join persons pe on pe.id = g.person_id
    left join c on c.registration_id = g.id
    where g.total_fee <> coalesce(c.charged, 0)
    order by b.code, g.reg_no`)) {
    add({ branch: r.code, check: 'total fee = charges less discounts', detail: `${r.reg_no}: total fee ${rupees(r.fee)}, charges less discounts ${rupees(r.charged)} (difference ${rupees(r.fee - Number(r.charged))})`,
      registrationId: r.id, regNo: r.reg_no, student: r.student, amount: r.fee - Number(r.charged), date: r.day })
  }

  // 5. Nobody has paid more than they owe.
  for (const r of await rows<{ code: string; id: string; reg_no: string; student: string; balance: number }>(sql`
    select b.code, g.id::text as id, g.reg_no, trim(pe.first_name || ' ' || coalesce(pe.last_name, '')) as student, v.balance from v_fee_balance v
    join registrations g on g.id = v.registration_id join branches b on b.id = g.branch_id join persons pe on pe.id = g.person_id
    where v.balance < 0 order by b.code, g.reg_no`)) {
    add({ branch: r.code, check: 'no overpayment', detail: `${r.reg_no}: paid ${rupees(-r.balance)} more than the fee`, registrationId: r.id, regNo: r.reg_no, student: r.student, amount: -r.balance })
  }

  const [c] = await rows<{ branches: number; payments: number }>(sql`select (select count(*)::int from branches) as branches, (select count(*)::int from payments) as payments`)
  return { branches: c.branches, payments: c.payments, problems }
}
