// Daily job: queue today's fee reminders, then deliver whatever can be delivered (Settings → Reminders).
// The panel runs this by itself (Settings → Scheduled jobs); this script is for running it by hand. Safe to run more than once.
import { pool } from '../lib/db/client'
import { JOBS } from '../lib/job-registry'

async function main() {
  const r = await JOBS.reminders.run()
  console.log('[reminders]', JSON.stringify(r.summary))
  await pool.end()
}
main().catch((e) => { console.error(e); process.exit(1) })
