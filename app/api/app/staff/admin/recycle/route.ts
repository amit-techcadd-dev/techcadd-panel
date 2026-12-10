import { withTenant } from '@/lib/db/withTenant'
import { KEEP_DAYS, listRecycle } from '@/modules/ops/recycle'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Recycle Bin (as app/(panel)/recycle-bin): what was deleted in the last 30 days (head office: every branch;
// with the bin rights: the branch; everyone else: what they deleted). Deleting for good stays in the panel.
export const GET = staffRoute('Recycle Bin', async ({ ctx: { actor, ok, isSuper } }) => {
  const rows = await withTenant(actor, (tx) => listRecycle(tx, actor))
  return plain({ rows, days: KEEP_DAYS, canRestore: ok('update', 'recycle'), canRestoreUser: ok('update', 'user'), scope: isSuper ? 'all' : ok('read', 'recycle') ? 'branch' : 'mine' })
})
