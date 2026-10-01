import { providerFor, reminderChannel } from '@/lib/notify/providers'
import { withSystem } from '@/lib/db/withTenant'
import { jobAuthorized, runJob } from '@/lib/jobs'
import { dispatchQueued, generateFeeReminders } from '@/modules/notifications/service'

export const dynamic = 'force-dynamic'

// Called once a day by a scheduler (Coolify "Scheduled Task", or any cron):
//   wget -qO- --header="Authorization: Bearer $CRON_SECRET" --post-data='' http://127.0.0.1:3000/api/jobs/reminders
// Safe to call repeatedly: the same reminder is never queued or sent twice.
export async function POST(req: Request) {
  if (!jobAuthorized(req)) return Response.json({ error: 'unauthorized' }, { status: 401 })
  const r = await runJob('reminders', async () => {
    const channel = reminderChannel()
    const gen = await withSystem((tx) => generateFeeReminders(tx, channel))
    const sent = await withSystem((tx) => dispatchQueued(tx, providerFor))
    return { ok: true, summary: { channel, providerConfigured: !!providerFor(channel), ...gen, ...sent } }
  })
  return Response.json({ ok: r.ok, ...r.summary, ...(r.error ? { error: r.error } : {}) }, { status: r.error ? 500 : 200 })
}
