// The daily money report: its totals add up and match the payments / expenses of that day. Nothing is sent.
import assert from 'node:assert/strict'
import { sql } from 'drizzle-orm'
import { withSystem } from '@/lib/db/withTenant'
import { dailyMoney, dailyMoneyMail, dailyMoneyWhatsApp, yesterdayIST } from '@/modules/reports/daily-money'

async function main() {
  assert.equal(yesterdayIST(new Date('2026-11-19T20:00:00Z')), '2026-11-19') // 01:30 IST on the 20th
  assert.equal(yesterdayIST(new Date('2026-11-19T05:00:00Z')), '2026-11-18')
  // the latest day with a payment, so there is something to add up
  const day = await withSystem(async (tx) => (await tx.execute<{ d: string | null }>(sql`
    select max((paid_at at time zone 'Asia/Kolkata')::date)::text as d from v_live_payments`)).rows[0]?.d) ?? yesterdayIST()
  const d = await dailyMoney(day)
  const direct = await withSystem(async (tx) => (await tx.execute<{ n: string }>(sql`
    select coalesce(sum(p.amount), 0) as n from v_live_payments p join receipts r on r.payment_id = p.id where (p.paid_at at time zone 'Asia/Kolkata')::date = ${day}::date`)).rows[0].n)
  assert.equal(d.collected, Number(direct), 'collection = that day’s live payments')
  assert.equal(d.collected, d.branches.reduce((s, b) => s + b.collected, 0), 'branches add up')
  assert.equal(d.collected, d.modes.reduce((s, m) => s + m.total, 0), 'modes add up')
  assert.equal(d.net, d.collected - d.spent)
  const m = dailyMoneyMail(d, 'https://example.test/collection')
  assert.ok(m.subject.includes('collection ₹') && m.html.includes('Branch-wise'))
  const w = dailyMoneyWhatsApp(d)
  assert.ok(Object.values(w).every((v) => v && !/\n/.test(v)), 'WhatsApp parameters are one line each')
  console.log(`ok ${day}: ${d.branches.length} branches with money, ${d.idle.length} without, ${d.payments} payments`)
  console.log(m.subject)
  console.log('daily-report: all passed')
}
main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1) })
