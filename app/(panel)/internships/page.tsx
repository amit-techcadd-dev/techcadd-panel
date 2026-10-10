export const dynamic = 'force-dynamic'
import { InternshipsPanel } from '@/components/internships-panel'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { todayIST } from '@/modules/fees/plan'
import { listInternships } from '@/modules/letters/service'

// Documents / Internship Requests: internship letters. Tab and search live in the address (?tab=&q=).
export default async function Page({ searchParams }: { searchParams: Promise<{ tab?: string; q?: string }> }) {
  const { actor, ok, isSuper, needsBranch } = await requirePage('Internship Requests')
  const sp = await searchParams
  const tab = sp.tab ?? 'offer'
  const filters = { tab, q: (sp.q ?? '').slice(0, 80) }
  const data = await withTenant(actor, (tx) => listInternships(tx, actor, { tab, q: filters.q, today: todayIST(), branchId: actor.branchId }))
  return <InternshipsPanel page="requests" data={data} filters={filters} showBranch={isSuper && !actor.branchId} needsBranch={needsBranch} can={{ request: ok('create', 'certificate'), issue: ok('approve', 'certificate') }} />
}
