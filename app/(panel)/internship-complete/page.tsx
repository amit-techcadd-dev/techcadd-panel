export const dynamic = 'force-dynamic'
import { InternshipsPanel } from '@/components/internships-panel'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { todayIST } from '@/modules/fees/plan'
import { lettersFromRegistrations, listInternships, listTemplates } from '@/modules/letters/service'

// Documents / Internship Complete: internship letters. Tab and search live in the address (?tab=&q=). Students ticked for
// internship letters at registration show under "From registrations" (the first tab while any are waiting).
export default async function Page({ searchParams }: { searchParams: Promise<{ tab?: string; q?: string }> }) {
  const { actor, ok, isSuper, needsBranch } = await requirePage('Internship Complete')
  const sp = await searchParams
  const q = (sp.q ?? '').slice(0, 80)
  const d = await withTenant(actor, async (tx) => {
    const fromReg = (await lettersFromRegistrations(tx, actor, { q, branchId: actor.branchId })).filter((r) => r.completion)
    const tab = sp.tab ?? (fromReg.length ? 'from' : 'requested')
    return { tab, fromReg, data: await listInternships(tx, actor, { tab, q, today: todayIST(), branchId: actor.branchId }), templates: await listTemplates(tx) }
  })
  return <InternshipsPanel page="complete" data={d.data} fromReg={d.fromReg} templates={d.templates} filters={{ tab: d.tab, q }} showBranch={isSuper && !actor.branchId} needsBranch={needsBranch} can={{ request: ok('create', 'certificate'), issue: ok('approve', 'certificate') }} />
}
