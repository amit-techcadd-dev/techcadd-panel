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
export async function GET(req: Request) {
  const explain = new URL(req.url).searchParams.get('explain') === '1'
  const { actor } = await getActor()
  if (!isHeadOffice(actor)) return Response.json({ error: 'Head office only' }, { status: 403 })
  const out: Record<string, unknown> = { branch: actor.branchId ?? 'all' }
  const t0 = performance.now()
  await withTenant(actor, async (tx) => {
    // table sizes (whole database, as head office sees it)
    const sizes: Record<string, number> = {}
    for (const t of ['registrations', 'persons', 'fee_ledger', 'payments', 'legacy_payments', 'installments', 'attendance', 'assessments', 'batch_members', 'batch_topics', 'student_topics', 'course_topics', 'certificate_requests', 'certificates', 'certificate_prints', 'settings']) {
      sizes[t] = Number((await tx.execute<{ n: number }>(sql.raw(`select count(*)::int as n from ${t}`))).rows[0]?.n ?? 0)
    }
    out.rows = sizes
    // ?explain=1: the plan of each statement over a second (at most three)
    const plans: string[] = []
    if (explain) {
      const exec = tx.execute.bind(tx)
      ;(tx as unknown as { execute: typeof tx.execute }).execute = (async (q: Parameters<typeof tx.execute>[0]) => {
        const t = performance.now()
        const res = await exec(q)
        if (performance.now() - t > 1000 && plans.length < 3) {
          const p = await exec(sql`explain (analyze, timing off, buffers off) ${q}`)
          plans.push(`${Math.round(performance.now() - t)} ms\n` + (p.rows as { 'QUERY PLAN': string }[]).map((r) => r['QUERY PLAN']).join('\n').slice(0, 12000))
        }
        return res
      }) as typeof tx.execute
    }
    out.plans = plans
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
    // the database's settings, and the slow ones again with JIT compilation off
    const show = async (k: string) => (await tx.execute<Record<string, string>>(sql.raw(`show ${k}`))).rows[0]?.[k]
    out.settings = { version: await show('server_version'), jit: await show('jit'), jit_above_cost: await show('jit_above_cost'), work_mem: await show('work_mem'), shared_buffers: await show('shared_buffers'), max_parallel_workers_per_gather: await show('max_parallel_workers_per_gather') }
    await tx.execute(sql`set local jit = off`)
    await time('nojit_summaries', () => summaries(tx, actor))
    await time('nojit_certificateDesk_requests', () => certificateDesk(tx, actor, { list: 'requests', today, branchId: actor.branchId }))
    await time('nojit_certificatePage', () => certificatePage(tx, actor, { limit: 25 }))
    await time('nojit_listFeesPage', () => listFeesPage(tx, actor, { limit: 25 }))
  })
  out.total = Math.round(performance.now() - t0)
  return Response.json(out, { headers: { 'cache-control': 'no-store' } })
}
