export const dynamic = 'force-dynamic'
import { PrintDesk } from '@/components/print-desk'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { printQueue } from '@/modules/certificates/printing'
import { cookies } from 'next/headers'
import { pageSize, ROWS_COOKIE } from '@/lib/list-query'

// Documents / Print Certificates. Filters in the address: ?q=&status= (waiting by default, so the queue opens on the work)
export default async function Page({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; page?: string; size?: string }> }) {
  const { actor, ok, isSuper } = await requirePage('Print Certificates')
  const sp = await searchParams
  const filters = { q: (sp.q ?? '').slice(0, 80), status: sp.status === 'printed' || sp.status === 'all' ? sp.status : 'waiting' }
  // ?page= (from 1) and ?size= (25 / 50 / 75 / 100, else the rows-per-page this person picked for every list)
  const size = pageSize({ size: Number(sp.size) || Number((await cookies()).get(ROWS_COOKIE)?.value) })
  const page = Math.max(0, Math.min(100000, (Number.parseInt(sp.page ?? '1', 10) || 1) - 1))
  const data = await withTenant(actor, (tx) => printQueue(tx, actor, { status: filters.status === 'all' ? '' : filters.status, q: filters.q, branchId: actor.branchId, limit: size, offset: page * size }))
  return <PrintDesk data={data} filters={filters} page={page} size={size} canPrint={ok('update', 'printing')} canMark={ok('complete', 'printing')} showBranch={isSuper && !actor.branchId} />
}
