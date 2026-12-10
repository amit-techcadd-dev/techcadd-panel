import { withTenant } from '@/lib/db/withTenant'
import { compareData, listCharts, usableMetrics, type CompareData } from '@/modules/reports/compare'
import { listBranches } from '@/modules/branches/service'
import { STARTERS, type CompareSpec } from '@/lib/panel/compare-spec'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Compare (as app/(panel)/compare), read only: the comparison charts this person built in the panel, each
// worked out live. With none saved yet, the ready-made ones their ticks allow (not saved; building charts stays in the panel).
export const GET = staffRoute('Compare', async ({ ctx: { actor, isSuper, ok } }) => {
  const metrics = usableMetrics(actor)
  const out = await withTenant(actor, async (tx) => {
    // the branches' names as the panel's page has them (head office: every branch; a branch: its own)
    const names = (await listBranches(tx)).map((b) => ({ id: b.id, name: b.name }))
    const saved = await listCharts(tx, actor)
    const starters = saved.length ? [] : STARTERS.filter((s) => metrics.includes(s.spec.metric) && (s.needs !== 'super' || isSuper) && (s.spec.mode !== 'categories' || ok('read', 'expense')))
    const list: { id: string; spec: CompareSpec }[] = saved.length ? saved : starters.map((s, i) => ({ id: `starter-${i}`, spec: s.spec }))
    const charts: { id: string; title: string; chart: 'line' | 'bar'; data: CompareData | null; error: string | null }[] = []
    for (const c of list) {
      try { charts.push({ id: c.id, title: c.spec.title, chart: c.spec.chart, data: await compareData(tx, actor, c.spec, names), error: null }) }
      catch (e) { charts.push({ id: c.id, title: c.spec.title, chart: c.spec.chart, data: null, error: e instanceof Error ? e.message : 'Could not work this chart out' }) }
    }
    return { charts, starters: !saved.length }
  })
  return plain(out)
})
