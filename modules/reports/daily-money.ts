// The daily money report (job "daily_report", 10:00 by default): yesterday's collection, expenses and net, split by
// branch and by mode of payment, mailed to Settings → E-mail → "Daily report e-mails" and sent on WhatsApp to
// Settings → WhatsApp → "Daily report numbers". Collection counts as on the Collection page (live payments with a
// receipt, by the day in India); expenses as on the Expenses page (by the day spent, head office's own included).
import { sql } from 'drizzle-orm'
import { appOrigin } from '@/lib/app-url'
import { getConfig } from '@/lib/config/store'
import { withSystem } from '@/lib/db/withTenant'
import { log } from '@/lib/log'
import { providerFor } from '@/lib/notify/providers'
import { queueWhatsApp } from '@/modules/notifications/whatsapp-events'

export type DailyMoney = {
  day: string
  collected: number; payments: number; spent: number; net: number
  branches: { id: string | null; name: string; collected: number; payments: number; spent: number; net: number }[]
  modes: { name: string; total: number; count: number }[]
  /** active branches with no collection and no expense that day */
  idle: string[]
}

const inr = (paise: number) => (paise < 0 ? '-' : '') + '₹' + Math.round(Math.abs(paise) / 100).toLocaleString('en-IN')
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const shortBranch = (n: string) => n.replace(/^techcadd\s*/i, '').trim() || n
const longDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

/** Yesterday in India, YYYY-MM-DD. */
export function yesterdayIST(now = new Date()) {
  const ist = new Date(now.getTime() + 330 * 60_000)
  ist.setUTCDate(ist.getUTCDate() - 1)
  return ist.toISOString().slice(0, 10)
}

export async function dailyMoney(day: string): Promise<DailyMoney> {
  return withSystem(async (tx) => {
    const pay = (await tx.execute<{ id: string; total: string; count: string }>(sql`
      select pay.branch_id as id, sum(pay.amount) as total, count(*) as count
      from v_live_payments pay join receipts rc on rc.payment_id = pay.id
      where (pay.paid_at at time zone 'Asia/Kolkata')::date = ${day}::date group by 1`)).rows
    const exp = (await tx.execute<{ id: string | null; total: string }>(sql`
      select e.branch_id as id, sum(e.amount) as total from expenses e where e.spent_on = ${day}::date group by 1`)).rows
    const modes = (await tx.execute<{ name: string; total: string; count: string }>(sql`
      select m.value as name, sum(pay.amount) as total, count(*) as count
      from v_live_payments pay join receipts rc on rc.payment_id = pay.id join lookups m on m.id = pay.mode_id
      where (pay.paid_at at time zone 'Asia/Kolkata')::date = ${day}::date group by 1 order by 2 desc`)).rows
    const names = (await tx.execute<{ id: string; name: string; active: boolean }>(sql`select id, name, status = 'active' as active from branches order by name`)).rows
    const all = names
      .map((b) => {
        const p = pay.find((x) => x.id === b.id), e = exp.find((x) => x.id === b.id)
        const collected = Number(p?.total ?? 0), spent = Number(e?.total ?? 0)
        return { id: b.id, name: b.name, collected, payments: Number(p?.count ?? 0), spent, net: collected - spent, active: b.active }
      })
    const branches: DailyMoney['branches'] = all.filter((b) => b.collected || b.spent).map(({ active: _a, ...b }) => b)
      .sort((a, b) => b.collected - a.collected || a.name.localeCompare(b.name))
    const idle = all.filter((b) => b.active && !b.collected && !b.spent).map((b) => b.name)
    const ho = Number(exp.find((x) => x.id == null)?.total ?? 0)
    if (ho) branches.push({ id: null, name: 'Head office (own expenses)', collected: 0, payments: 0, spent: ho, net: -ho })
    const collected = branches.reduce((s, b) => s + b.collected, 0), spent = branches.reduce((s, b) => s + b.spent, 0)
    return {
      day, idle, collected, spent, net: collected - spent, payments: branches.reduce((s, b) => s + b.payments, 0), branches,
      modes: modes.map((m) => ({ name: m.name, total: Number(m.total), count: Number(m.count) })),
    }
  })
}

/** The mail: plain text and HTML. Pure, so it can be tested and previewed. */
export function dailyMoneyMail(d: DailyMoney, link: string) {
  const subject = `Daily report ${longDay(d.day)}: collection ${inr(d.collected)}, expenses ${inr(d.spent)}, net ${inr(d.net)}`
  const text = [
    `Daily report for ${longDay(d.day)}`, '',
    `Total collection: ${inr(d.collected)} (${d.payments} payment${d.payments === 1 ? '' : 's'})`,
    `Total expenses: ${inr(d.spent)}`, `Net: ${inr(d.net)}`, '',
    'Branch-wise:', ...(d.branches.length ? d.branches.map((b) => `${b.name}: collection ${inr(b.collected)} (${b.payments}), expenses ${inr(b.spent)}, net ${inr(b.net)}`) : ['No collection or expense in any branch']),
    ...(d.idle.length ? [`No collection: ${d.idle.join(', ')}`] : []), '',
    ...(d.modes.length ? ['By mode of payment:', ...d.modes.map((m) => `${m.name}: ${inr(m.total)} (${m.count})`), ''] : []),
    `Details: ${link}`,
  ].join('\n')
  const td = 'padding:6px 10px;border-bottom:1px solid #e5e7eb', th = `${td};text-align:left;background:#f1f5f9`
  const num = `${td};text-align:right;white-space:nowrap`
  const html = `<div style="font-family:Arial,sans-serif;font-size:13px;color:#1f2937">
<h2 style="margin:0 0 4px;font-size:17px;color:#10186a">Daily report: ${esc(longDay(d.day))}</h2>
<table style="border-collapse:collapse;margin:12px 0"><tr>
<td style="padding:10px 16px;background:#ecfdf5;border-radius:6px"><div style="color:#047857">Total collection</div><b style="font-size:18px">${inr(d.collected)}</b><div style="color:#64748b">${d.payments} payment${d.payments === 1 ? '' : 's'}</div></td><td style="width:10px"></td>
<td style="padding:10px 16px;background:#fef2f2;border-radius:6px"><div style="color:#b91c1c">Total expenses</div><b style="font-size:18px">${inr(d.spent)}</b></td><td style="width:10px"></td>
<td style="padding:10px 16px;background:#eef2ff;border-radius:6px"><div style="color:#10186a">Net</div><b style="font-size:18px">${inr(d.net)}</b></td></tr></table>
<h3 style="margin:16px 0 6px;font-size:14px">Branch-wise</h3>
<table style="border-collapse:collapse;min-width:420px"><tr><th style="${th}">Branch</th><th style="${th};text-align:right">Collection</th><th style="${th};text-align:right">Payments</th><th style="${th};text-align:right">Expenses</th><th style="${th};text-align:right">Net</th></tr>
${d.branches.map((b) => `<tr><td style="${td}">${esc(b.name)}</td><td style="${num}">${inr(b.collected)}</td><td style="${num}">${b.payments}</td><td style="${num}">${inr(b.spent)}</td><td style="${num}">${inr(b.net)}</td></tr>`).join('')}
${d.branches.length ? '' : `<tr><td style="${td}" colspan="5">No collection or expense in any branch</td></tr>`}
<tr><td style="${td}"><b>Total</b></td><td style="${num}"><b>${inr(d.collected)}</b></td><td style="${num}"><b>${d.payments}</b></td><td style="${num}"><b>${inr(d.spent)}</b></td><td style="${num}"><b>${inr(d.net)}</b></td></tr></table>
${d.idle.length ? `<p style="margin:8px 0 0;color:#64748b">No collection: ${esc(d.idle.join(', '))}</p>` : ''}
${d.modes.length ? `<h3 style="margin:16px 0 6px;font-size:14px">By mode of payment</h3><table style="border-collapse:collapse">${d.modes.map((m) => `<tr><td style="${td}">${esc(m.name)}</td><td style="${num}">${inr(m.total)}</td><td style="${num}">${m.count}</td></tr>`).join('')}</table>` : ''}
<p style="margin-top:18px"><a href="${esc(link)}" style="background:#10186a;color:#fff;padding:8px 14px;border-radius:6px;text-decoration:none">Open Collection</a></p></div>`
  return { subject, text, html }
}

/** WhatsApp parameters: {{1}} the day, {{2}} the totals, {{3}} the branch split (one line each: WhatsApp's rule). */
export function dailyMoneyWhatsApp(d: DailyMoney) {
  return {
    day: longDay(d.day),
    totals: `Collection ${inr(d.collected)} (${d.payments} payments) | Expenses ${inr(d.spent)} | Net ${inr(d.net)}`,
    branches: [d.branches.map((b) => `${shortBranch(b.name)}: ${inr(b.collected)}${b.spent ? `, exp ${inr(b.spent)}` : ''}`).join(' | ') || 'No collection',
      d.idle.length ? `No collection: ${d.idle.map(shortBranch).join(', ')}` : ''].filter(Boolean).join(' | '),
  }
}

export async function sendDailyMoneyReport(day = yesterdayIST()): Promise<{ ok: boolean; summary: Record<string, unknown> }> {
  const [e, w] = await Promise.all([getConfig('email'), getConfig('whatsapp')])
  const emails = [...new Set((e.config.reportEmails ?? []).map((x) => x.trim().toLowerCase()).filter(Boolean))]
  const numbers = [...new Set(w.config.reportNumbers ?? [])]
  const d = await dailyMoney(day)
  const base = { day, collection: d.collected / 100, expenses: d.spent / 100, net: d.net / 100 }
  if (!emails.length && !numbers.length) return { ok: true, summary: { ...base, sent: 0, note: 'No daily report e-mails or numbers in Settings: nothing was sent' } }

  const origin = await appOrigin()
  const m = dailyMoneyMail(d, `${origin}/collection?from=${day}&to=${day}`)
  let sent = 0, failed = 0
  const mail = emails.length ? await providerFor('email', null) : null
  if (mail) {
    for (const to of emails) {
      const r = await mail.send({ channel: 'email', to, subject: m.subject, body: m.text, html: m.html, template: 'daily_report' }).catch((err: unknown) => ({ ok: false as const, error: String(err), retryable: true }))
      if (r.ok) sent++
      else { failed++; log.warn('daily_report.mail_failed', { to, error: r.error }) }
    }
  }
  let whatsapp = 0
  if (numbers.length) {
    const v = dailyMoneyWhatsApp(d)
    whatsapp = await withSystem(async (tx) => {
      const b = (await tx.execute<{ id: string }>(sql`select id from branches where is_active order by created_at limit 1`)).rows[0]
      if (!b) return 0
      let n = 0
      for (const phone of numbers) if (await queueWhatsApp(tx, 'daily_report', { branchId: b.id, phone, vars: v, once: `${day}:${phone}` })) n++
      return n
    })
  }
  return { ok: failed === 0, summary: { ...base, mails: sent, failed, whatsapp, emailNotSetUp: emails.length && !mail ? 'Settings → E-mail is not set up' : null } }
}
