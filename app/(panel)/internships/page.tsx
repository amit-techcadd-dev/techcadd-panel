export const dynamic = 'force-dynamic'
import { InternshipsPanel } from '@/components/internships-panel'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { todayIST } from '@/modules/fees/plan'
import { lettersFromRegistrations, listInternships, listTemplates } from '@/modules/letters/service'

// Documents / Internship Requests: internship letters. Tab and search live in the address (?tab=&q=).
export default async function Page({ searchParams }: { searchParams: Promise<{ tab?: string; q?: string }> }) {
  const { actor, ok, isSuper, needsBranch } = await requirePage('Internship Requests')
  const sp = await searchParams
  const tab = sp.tab ?? 'offer'
  const filters = { tab, q: (sp.q ?? '').slice(0, 80) }
  const d = await withTenant(actor, async (tx) => ({
    data: await listInternships(tx, actor, { tab, q: filters.q, today: todayIST(), branchId: actor.branchId }),
    fromReg: await lettersFromRegistrations(tx, actor, { q: filters.q, branchId: actor.branchId }),
    templates: await listTemplates(tx),
  }))
  return <InternshipsPanel page="requests" data={d.data} fromReg={d.fromReg} templates={d.templates} filters={filters} showBranch={isSuper && !actor.branchId} needsBranch={needsBranch} can={{ request: ok('create', 'certificate'), issue: ok('approve', 'certificate') }} />
}
