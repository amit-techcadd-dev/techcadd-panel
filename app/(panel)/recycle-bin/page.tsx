export const dynamic = 'force-dynamic'
import { RecycleBin } from '@/components/recycle-bin'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { KEEP_DAYS, listRecycle } from '@/modules/ops/recycle'

// Recycle Bin (everyone): what was deleted in the last 30 days — head office: every branch; with the bin rights: the branch;
// everyone else: what they deleted. Restore with the bin rights; delete for good: head office only.
export default async function Page() {
  const { actor, ok, isSuper } = await requirePage('Recycle Bin')
  const rows = await withTenant(actor, (tx) => listRecycle(tx, actor))
  return <RecycleBin rows={rows} days={KEEP_DAYS} canRestore={ok('update', 'recycle')} canPurge={isSuper && ok('delete', 'recycle')}
    scope={isSuper ? 'all' : ok('read', 'recycle') ? 'branch' : 'mine'} />
}
