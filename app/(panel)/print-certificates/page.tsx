export const dynamic = 'force-dynamic'
import { PrintDesk } from '@/components/print-desk'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { printQueue } from '@/modules/certificates/printing'

// Documents / Print Certificates. Filters in the address: ?q=&status= (waiting by default, so the queue opens on the work)
export default async function Page({ searchParams }: { searchParams: Promise<{ q?: string; status?: string }> }) {
  const { actor, ok, isSuper } = await requirePage('Print Certificates')
  const sp = await searchParams
  const filters = { q: (sp.q ?? '').slice(0, 80), status: sp.status === 'printed' || sp.status === 'all' ? sp.status : 'waiting' }
  const data = await withTenant(actor, (tx) => printQueue(tx, actor, { status: filters.status === 'all' ? '' : filters.status, q: filters.q, branchId: actor.branchId }))
  return <PrintDesk data={data} filters={filters} canPrint={ok('update', 'printing')} canMark={ok('complete', 'printing')} showBranch={isSuper && !actor.branchId} />
}
