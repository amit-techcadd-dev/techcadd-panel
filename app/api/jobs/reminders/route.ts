import { timingSafeEqual } from 'crypto'
import { providerFor, reminderChannel } from '@/lib/notify/providers'
import { withSystem } from '@/lib/db/withTenant'
import { dispatchQueued, generateFeeReminders } from '@/modules/notifications/service'

export const dynamic = 'force-dynamic'

// Called once a day by a scheduler (Coolify "Scheduled Task", or any cron):
//   wget -qO- --header="Authorization: Bearer $CRON_SECRET" --post-data='' http://127.0.0.1:3000/api/jobs/reminders
// Safe to call repeatedly: the same reminder is never queued or sent twice.
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET
  const given = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
  const a = Buffer.from(given), b = Buffer.from(secret ?? '')
  if (!secret || a.length !== b.length || !timingSafeEqual(a, b)) return Response.json({ error: 'unauthorized' }, { status: 401 })

  const channel = reminderChannel()
  const gen = await withSystem((tx) => generateFeeReminders(tx, channel))
  const sent = await withSystem((tx) => dispatchQueued(tx, providerFor))
  return Response.json({ channel, providerConfigured: !!providerFor(channel), ...gen, ...sent })
}
