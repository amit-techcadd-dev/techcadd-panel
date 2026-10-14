// Shared plumbing for scheduled jobs: bearer-secret check, a job_runs row per run, structured logs,
// and an optional e-mail alert (ALERT_EMAIL + a configured e-mail provider) when a run fails.
import { timingSafeEqual } from 'crypto'
import { eq } from 'drizzle-orm'
import { jobRuns } from '@/lib/db/schema'
import { withSystem } from '@/lib/db/withTenant'
import { log } from '@/lib/log'
import { getConfig } from '@/lib/config/store'
import { providerFor } from '@/lib/notify/providers'
import { serverSecret } from '@/lib/auth/secret'

/** True when the request carries `Authorization: Bearer $CRON_SECRET`. */
export function jobAuthorized(req: Request): boolean {
  let secret: string
  try { secret = serverSecret('CRON_SECRET') } catch { return false } // unset or too short: outside job calls stay off
  const given = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
  const a = Buffer.from(given), b = Buffer.from(secret ?? '')
  return !!secret && a.length === b.length && timingSafeEqual(a, b)
}

export type JobOutcome = { ok: boolean; summary: Record<string, unknown> }

/** Runs `fn`, records the run in job_runs, logs it, and alerts on failure. Never throws. */
export async function runJob(job: string, fn: () => Promise<JobOutcome>): Promise<JobOutcome & { error?: string }> {
  const [run] = await withSystem((tx) => tx.insert(jobRuns).values({ job }).returning({ id: jobRuns.id }))
  const t0 = Date.now()
  let outcome: JobOutcome & { error?: string }
  try {
    outcome = await fn()
  } catch (e) {
    outcome = { ok: false, summary: {}, error: e instanceof Error ? e.message : String(e) }
  }
  await withSystem((tx) =>
    tx.update(jobRuns).set({ finishedAt: new Date(), ok: outcome.ok, summary: outcome.summary, error: outcome.error ?? null }).where(eq(jobRuns.id, run.id)),
  )
  const fields = { job, ms: Date.now() - t0, ...outcome.summary, ...(outcome.error ? { error: outcome.error } : {}) }
  if (outcome.ok) log.info('job.ok', fields)
  else {
    log.error('job.failed', fields)
    await alert(`techcadd job "${job}" failed`, JSON.stringify(fields, null, 2))
  }
  return outcome
}

async function alert(subject: string, body: string) {
  const to = (await getConfig('email')).config.alertEmail || process.env.ALERT_EMAIL
  const email = await providerFor('email')
  if (!to || !email) return
  const r = await email.send({ channel: 'email', to, body: `${subject}\n\n${body}`, template: 'ops_alert' }).catch((e: unknown) => ({ ok: false, error: String(e) }))
  if (!r.ok) log.warn('alert.not_sent', { subject, error: 'error' in r ? r.error : undefined })
}
