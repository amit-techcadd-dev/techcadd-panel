import { jobAuthorized } from '@/lib/jobs'
import { runNamedJob } from '@/lib/job-registry'

export const dynamic = 'force-dynamic'

// The daily money report. The panel runs it by itself at the time set in Settings → Scheduled jobs; an outside
// scheduler can call it too:
//   wget -qO- --header="Authorization: Bearer $CRON_SECRET" --post-data='' http://127.0.0.1:3000/api/jobs/daily_report
// Yesterday's collection, expenses and branch-wise split to the daily report e-mails and numbers (modules/reports/daily-money.ts).
export async function POST(req: Request) {
  if (!jobAuthorized(req)) return Response.json({ error: 'unauthorized' }, { status: 401 })
  const r = await runNamedJob('daily_report')
  return Response.json({ ok: r.ok, ...r.summary, ...(r.error ? { error: r.error } : {}) }, { status: r.error ? 500 : 200 })
}
