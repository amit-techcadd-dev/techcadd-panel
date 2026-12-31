// The panel's own scheduler (started from instrumentation.ts in the server process). Every minute it delivers due
// webhooks and queued messages (WhatsApp on events), and runs each daily job once a day at the time set in
// Settings → Scheduled jobs (India time). A job that already ran that day (by the scheduler, Run now, or an outside cron) is not run again by the scheduler.
// Several app instances: a Postgres advisory lock lets only one of them run a job at a time.
import { sql } from 'drizzle-orm'
import { getConfig, type JobKey } from '@/lib/config/store'
import { pool } from '@/lib/db/client'
import { withSystem } from '@/lib/db/withTenant'
import { log } from '@/lib/log'

const ist = (d = new Date()) => {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d)
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? '00'
  return { day: `${g('year')}-${g('month')}-${g('day')}`, time: `${g('hour') === '24' ? '00' : g('hour')}:${g('minute')}` }
}

let busy = false

async function tick() {
  if (busy) return
  busy = true
  try {
    const { deliverMessages, deliverWebhooks, runNamedJob } = await import('@/lib/job-registry')
    await deliverWebhooks().catch((e) => log.warn('scheduler.webhooks', { error: String(e) }))
    await deliverMessages().catch((e) => log.warn('scheduler.messages', { error: String(e) }))
    // calls and leads whose time with the counselor is up go to the RM team (Settings → Rules)
    await import('@/modules/leads/rm').then((m) => m.transferDueLeads()).catch((e) => log.warn('scheduler.rm', { error: String(e) }))
    // students whose course end date has come and whose certificate is issued become Completed
    await import('@/modules/registrations/completion').then((m) => m.completeOverCourses()).catch((e) => log.warn('scheduler.complete', { error: String(e) }))
    // phone notifications for the mobile app: the bell, attendance reminders, today's classes (every 5 minutes)
    await import('@/modules/notifications/push').then((m) => m.pushTick()).catch((e) => log.warn('scheduler.push', { error: String(e) }))
    const cfg = (await getConfig('jobs')).config
    if (cfg.scheduler !== 'panel') return
    const now = ist()
    for (const key of ['reminders', 'reconcile', 'purge', 'escalations', 'daily_report', 'leavers', 'payroll'] as JobKey[]) {
      const j = cfg[key]
      if (!j?.enabled || !/^\d{2}:\d{2}$/.test(j.time) || now.time < j.time) continue
      const client = await pool.connect()
      try {
        const lock = (await client.query<{ ok: boolean }>('select pg_try_advisory_lock(hashtext($1)) as ok', [`job:${key}`])).rows[0]?.ok
        if (!lock) continue
        try {
          // once a day; a run that broke with an error (a database fault, a deploy mid-run) is tried again 30 min later,
          // up to 3 times a day, instead of waiting for tomorrow. A finished run (a money mismatch included) or one still
          // running counts as done (one unfinished after an hour was cut off: broken). Re-running is safe: reminders and
          // wishes carry a dedupe key, so none goes out twice.
          const today = await withSystem(async (tx) => (await tx.execute<{ done: number; errors: number; recent: boolean | null }>(sql`
            with r as (select started_at, error is not null or (finished_at is null and started_at < now() - interval '1 hour') as broke
              from job_runs where job = ${key} and (started_at at time zone 'Asia/Kolkata')::date = ${now.day}::date)
            select count(*) filter (where not broke)::int as done, count(*) filter (where broke)::int as errors,
              max(started_at) filter (where broke) > now() - interval '30 minutes' as recent from r`)).rows[0])
          if (!today?.done && (today?.errors ?? 0) < 3 && !today?.recent) {
            log.info('scheduler.run', { job: key, at: now })
            await runNamedJob(key)
          }
        } finally {
          await client.query('select pg_advisory_unlock(hashtext($1))', [`job:${key}`])
        }
      } finally {
        client.release()
      }
    }
  } catch (e) {
    log.error('scheduler.tick', { error: e instanceof Error ? e.message : String(e) })
  } finally {
    busy = false
  }
}

/** Starts the minute timer once per server process. */
export function startScheduler() {
  const g = globalThis as { __tcScheduler?: NodeJS.Timeout }
  if (g.__tcScheduler) return
  g.__tcScheduler = setInterval(() => void tick(), 60_000)
  setTimeout(() => void tick(), 15_000)
  log.info('scheduler.started', {})
}
