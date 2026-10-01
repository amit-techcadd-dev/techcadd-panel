import { withSystem } from '@/lib/db/withTenant'
import { jobAuthorized, runJob } from '@/lib/jobs'
import { reconcile } from '@/modules/ops/reconcile'

export const dynamic = 'force-dynamic'

// Nightly money check. Schedule like the reminders job:
//   wget -qO- --header="Authorization: Bearer $CRON_SECRET" --post-data='' http://127.0.0.1:3000/api/jobs/reconcile
// Read-only. Any mismatch marks the run failed, which alerts the super admin (dashboard, and e-mail if ALERT_EMAIL is set).
export async function POST(req: Request) {
  if (!jobAuthorized(req)) return Response.json({ error: 'unauthorized' }, { status: 401 })
  const r = await runJob('reconcile', async () => {
    const res = await withSystem((tx) => reconcile(tx))
    return { ok: res.problems.length === 0, summary: { branches: res.branches, payments: res.payments, problems: res.problems.slice(0, 50), problemCount: res.problems.length } }
  })
  return Response.json({ ok: r.ok, ...r.summary, ...(r.error ? { error: r.error } : {}) }, { status: r.error ? 500 : 200 })
}
