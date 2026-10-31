export const dynamic = 'force-dynamic'
import { ComparePanel } from '@/components/compare-panel'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { compareData, listCharts, usableMetrics, type CompareData } from '@/modules/reports/compare'

// Compare: the comparison charts this person built (months against each other, branches side by side, expense
// categories…), all on one screen, each worked out live. Saved per person; ready-made ones to start from.
export default async function Page() {
  const { actor, isSuper, branches, ok } = await requirePage('Compare')
  const names = branches.map((b) => ({ id: b.id, name: b.name }))
  const d = await withTenant(actor, async (tx) => {
    const charts = await listCharts(tx, actor)
    const out: { id: string; spec: (typeof charts)[number]['spec']; data: CompareData | null; error: string | null }[] = []
    for (const c of charts) {
      try { out.push({ ...c, data: await compareData(tx, actor, c.spec, names), error: null }) }
      catch (e) { out.push({ ...c, data: null, error: e instanceof Error ? e.message : 'Could not work this chart out' }) }
    }
    return out
  })
  return <ComparePanel charts={d} metrics={usableMetrics(actor)} isSuper={isSuper} branches={isSuper ? names : []} canExpense={ok('read', 'expense')} />
}
