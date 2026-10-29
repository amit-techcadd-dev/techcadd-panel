import { sql } from 'drizzle-orm'
import { getActor } from '@/lib/auth/current'
import { withTenant } from '@/lib/db/withTenant'
import { isHeadOffice } from '@/modules/certificates/override'
import { certificateDesk } from '@/modules/certificates/documents'
import { certificatePage } from '@/modules/certificates/service'
import { listCallsPage, listEnquiries } from '@/modules/enquiries/service'
import { listFeesPage } from '@/modules/fees/service'
import { listRegistrations } from '@/modules/registrations/service'
import { summaries } from '@/modules/reports/service'
import { todayIST } from '@/modules/fees/plan'

export const dynamic = 'force-dynamic'

// Head office only: how long the slow list pages' data takes on this server, for the branch being worked in, and
// whether the database has the faster fee balance (migration 0108). Timings and row counts only, nobody's details.
export async function GET() {
  const { actor } = await getActor()
  if (!isHeadOffice(actor)) return Response.json({ error: 'Head office only' }, { status: 403 })
  const out: Record<string, unknown> = { branch: actor.branchId ?? 'all' }
  const t0 = performance.now()
  await withTenant(actor, async (tx) => {
    const time = async (k: string, fn: () => Promise<unknown>) => {
      const t = performance.now()
      try { await fn(); out[k] = Math.round(performance.now() - t) } catch (e) { out[k] = `error: ${e instanceof Error ? e.message.slice(0, 120) : 'failed'}` }
    }
    await time('roundtrip_select1', () => tx.execute(sql`select 1`))
    const [v] = (await tx.execute<{ lateral: boolean }>(sql`select pg_get_viewdef('v_fee_balance'::regclass) ilike '%lateral%' as lateral`)).rows
    out.fee_balance_view_is_new = v?.lateral ?? null
    const today = todayIST()
    await time('summaries', () => summaries(tx, actor))
    await time('certificateDesk_requests', () => certificateDesk(tx, actor, { list: 'requests', today, branchId: actor.branchId }))
    await time('certificateDesk_issue', () => certificateDesk(tx, actor, { list: 'issue', today, branchId: actor.branchId }))
    await time('certificatePage', () => certificatePage(tx, actor, { limit: 25 }))
    await time('listFeesPage', () => listFeesPage(tx, actor, { limit: 25 }))
    await time('listCallsPage', () => listCallsPage(tx, actor, { limit: 25 }))
    await time('listEnquiries', () => listEnquiries(tx, actor, { limit: 25, visited: false }))
    await time('listRegistrations', () => listRegistrations(tx, actor, { limit: 25 }))
  })
  out.total = Math.round(performance.now() - t0)
  return Response.json(out, { headers: { 'cache-control': 'no-store' } })
}
