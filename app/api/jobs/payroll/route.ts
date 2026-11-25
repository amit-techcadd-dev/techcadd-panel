import { jobAuthorized } from '@/lib/jobs'
import { runNamedJob } from '@/lib/job-registry'

export const dynamic = 'force-dynamic'

// Works out last month's draft payroll for every branch once the month has ended (left alone if already worked out).
// The panel runs it by itself at the time set in Settings → Scheduled jobs; an outside scheduler can call it too:
//   wget -qO- --header="Authorization: Bearer $CRON_SECRET" --post-data='' http://127.0.0.1:3000/api/jobs/payroll
export async function POST(req: Request) {
  if (!jobAuthorized(req)) return Response.json({ error: 'unauthorized' }, { status: 401 })
  const r = await runNamedJob('payroll')
  return Response.json({ ok: r.ok, ...r.summary, ...(r.error ? { error: r.error } : {}) }, { status: r.error ? 500 : 200 })
}
