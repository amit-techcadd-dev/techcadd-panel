// The daily jobs, in one place: run by the panel's own scheduler (lib/scheduler.ts) at the times set in
// Settings → Scheduled jobs, by "Run now" there, or by an outside cron calling /api/jobs/<name>.
import { getConfig, type JobKey } from '@/lib/config/store'
import { withSystem } from '@/lib/db/withTenant'
import { runJob } from '@/lib/jobs'
import { providerFor } from '@/lib/notify/providers'
import { deliverPendingWebhooks } from '@/modules/integrations/webhooks'
import { dispatchQueued, generateFeeReminders } from '@/modules/notifications/service'
import { queueBirthdayWishes } from '@/modules/notifications/birthday'
import { sendCampusReminders } from '@/modules/campus/notify'
import { reconcile } from '@/modules/ops/reconcile'
import { purgeExpired } from '@/modules/ops/recycle'
import { pruneLoginLog } from '@/modules/auth/guard'
import { sendEscalationDigest } from '@/modules/overdues/digest'
import { sendDailyMoneyReport } from '@/modules/reports/daily-money'
import { switchOffLeavers } from '@/modules/hr/employees'
import { autoPayroll } from '@/modules/hr/payroll'

export const JOBS: Record<JobKey, { label: string; what: string; run: () => Promise<{ ok: boolean; summary: Record<string, unknown> }> }> = {
  reminders: {
    label: 'Fee reminders, birthday wishes & college reminders',
    what: 'Queues the day’s fee reminders (Settings → Reminders) the birthday e-mails of students whose birthday it is and Campus Connect’s reminders (the day before an activity, and for feedback), and sends them on the channels that are set up.',
    async run() {
      const cfg = (await getConfig('reminders')).config
      const gen = await withSystem((tx) => generateFeeReminders(tx, cfg))
      const bday = await withSystem((tx) => queueBirthdayWishes(tx))
      const campus = await sendCampusReminders().catch((e) => ({ campusReminders: 0, campusError: String(e) }))
      const sent = await withSystem((tx) => dispatchQueued(tx, providerFor))
      const ready = await Promise.all(cfg.channels.map(async (c) => [c, !!(await providerFor(c))] as const))
      return { ok: true, summary: { channels: cfg.channels.join(', '), notSetUp: ready.filter(([, on]) => !on).map(([c]) => c).join(', ') || null, ...gen, ...bday, ...sent, ...campus } }
    },
  },
  reconcile: {
    label: 'Money check',
    what: 'Checks every branch’s payments, receipts and ledger agree. Read-only; a mismatch marks the run failed and alerts head office.',
    async run() {
      const res = await withSystem((tx) => reconcile(tx))
      return { ok: res.problems.length === 0, summary: { branches: res.branches, payments: res.payments, problems: res.problems.slice(0, 2000), problemCount: res.problems.length } }
    },
  },
  purge: {
    label: 'Empty the Recycle Bin',
    what: 'Removes for good what has been in the Recycle Bin for more than 30 days. Anything with payments, receipts or a certificate is never removed. Also drops sign-in log entries older than 180 days.',
    run: async () => { await pruneLoginLog(); return purgeExpired() },
  },
  escalations: {
    label: 'Overdue escalations',
    what: 'E-mails each branch manager the overdue leads and fees that have reached them, and head office what has reached head office (days set in Settings → Rules). The same lists are on the Overdues page.',
    run: () => sendEscalationDigest(),
  },
  daily_report: {
    label: 'Daily money report',
    what: 'Mails yesterday’s total collection, expenses and net, branch-wise and by mode of payment, to the “Daily report e-mails” (Settings → E-mail), and sends it on WhatsApp to the “Daily report numbers” (Settings → WhatsApp).',
    run: () => sendDailyMoneyReport(),
  },
  leavers: {
    label: 'Switch off leavers',
    what: 'Switches off the login of every employee whose last working day (HR → Employees) has passed: they can no longer sign in; their attendance, leaves and history stay.',
    async run() { return { ok: true, summary: await withSystem((tx) => switchOffLeavers(tx)) } },
  },
  payroll: {
    label: 'Monthly payroll (payslips)',
    what: 'Once a month has ended, works out its draft payroll for every branch and for the core employees, from the salaries, attendance, leaves and late rules (as “Work out” on Payroll). A month already worked out is left alone; HR checks it and the accountant locks it.',
    async run() { const r = await withSystem((tx) => autoPayroll(tx)); return { ok: r.errors.length === 0, summary: r } },
  },
}

/** Runs a job now, recorded in job_runs (and alerting on failure). */
export const runNamedJob = (key: JobKey) => runJob(key, JOBS[key].run)

/** Sends webhook deliveries that are due (every minute by the scheduler). Not recorded per run: deliveries keep their own log. */
export const deliverWebhooks = () => deliverPendingWebhooks()

/**
 * Sends queued messages (every minute by the scheduler), so a WhatsApp "thank you for visiting" goes out while the
 * person is still at the desk, not with the next day's reminders. Rows being sent elsewhere are skipped (SKIP LOCKED).
 */
export async function deliverMessages() {
  // batches of 50, each saved as it goes, for up to ~40 s a minute: a Bulk WhatsApp send of thousands goes out in
  // minutes; stops when a batch is not full of messages that went out (nothing more, or the channel is not set up)
  const until = Date.now() + 40_000
  const total = { sent: 0, failed: 0, waiting: 0 }
  for (;;) {
    const r = await withSystem((tx) => dispatchQueued(tx, providerFor, 50))
    total.sent += r.sent; total.failed += r.failed; total.waiting = r.waiting
    if (r.sent + r.failed < 50 || Date.now() > until) return total
  }
}
