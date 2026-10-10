import { jobAuthorized } from '@/lib/jobs'
import { runNamedJob } from '@/lib/job-registry'

export const dynamic = 'force-dynamic'

// Nightly money check. The panel runs it by itself at the time set in Settings → Scheduled jobs; an outside
// scheduler can call it too:
//   wget -qO- --header="Authorization: Bearer $CRON_SECRET" --post-data='' http://127.0.0.1:3000/api/jobs/reconcile
// Read-only. Any mismatch marks the run failed, which alerts head office (dashboard, and the alert e-mail if set).
export async function POST(req: Request) {
  if (!jobAuthorized(req)) return Response.json({ error: 'unauthorized' }, { status: 401 })
  const r = await runNamedJob('reconcile')
  return Response.json({ ok: r.ok, ...r.summary, ...(r.error ? { error: r.error } : {}) }, { status: r.error ? 500 : 200 })
}
