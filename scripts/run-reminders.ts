// Daily job: queue today's fee reminders, then deliver whatever can be delivered.
// Schedule once a day (e.g. Coolify "Scheduled Task": `pnpm jobs:reminders`). Safe to run more than once.
import { pool } from '../lib/db/client'
import { providerFor, reminderChannel } from '../lib/notify/providers'
import { withSystem } from '../lib/db/withTenant'
import { dispatchQueued, generateFeeReminders } from '../modules/notifications/service'

async function main() {
  const channel = reminderChannel()
  const gen = await withSystem((tx) => generateFeeReminders(tx, channel))
  const sent = await withSystem((tx) => dispatchQueued(tx, providerFor))
  const note = providerFor(channel) ? '' : ' (no provider configured for this channel: messages stay queued)'
  console.log(`[reminders] channel=${channel} considered=${gen.considered} newly-queued=${gen.queued} sent=${sent.sent} failed=${sent.failed} waiting=${sent.waiting}${note}`)
  await pool.end()
}
main().catch((e) => { console.error(e); process.exit(1) })
