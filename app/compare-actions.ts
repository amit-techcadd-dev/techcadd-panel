'use server'
// Compare (modules/reports/compare.ts): thin server actions, as in app/actions.ts.
import { revalidatePath } from 'next/cache'
import { getActor } from '@/lib/auth/current'
import { withTenant } from '@/lib/db/withTenant'
import { userMessage } from '@/lib/errors'
import { loadPanelBase } from '@/lib/panel/base'
import { compareData, deleteChart, orderCharts, saveChart, type CompareData } from '@/modules/reports/compare'

type Result<T = undefined> = { ok: true; data?: T } | { ok: false; error: string }
async function run<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try { return { ok: true, data: await fn() } } catch (e) { return { ok: false, error: userMessage(e, 'Something went wrong. Please try again.', 'action.error') } }
}

/** The figures of a chart being built (the preview). */
export async function previewCompareAction(spec: unknown): Promise<Result<CompareData>> {
  const b = await loadPanelBase()
  return run(() => withTenant(b.actor, (tx) => compareData(tx, b.actor, spec, b.branches.map((x) => ({ id: x.id, name: x.name })))))
}

export async function saveCompareChartAction(id: string | null, spec: unknown) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => saveChart(tx, actor, id, spec)))
  if (r.ok) revalidatePath('/compare')
  return r
}

export async function deleteCompareChartAction(id: string) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => deleteChart(tx, actor, id)))
  if (r.ok) revalidatePath('/compare')
  return r
}

export async function orderCompareChartsAction(ids: string[]) {
  const { actor } = await getActor()
  const r = await run(() => withTenant(actor, (tx) => orderCharts(tx, actor, ids)))
  if (r.ok) revalidatePath('/compare')
  return r
}
