export const dynamic = 'force-dynamic'
import { StudentRequestsPanel } from '@/components/student-requests-panel'
import { can } from '@/lib/auth/permissions'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { listTransfers, mayAcceptTransfer, mayPlaceTransfer, transfersToPlace } from '@/modules/registrations/transfer'
import { hostBatches, listShares, mayHostShare, mayPlaceShare } from '@/modules/registrations/shares'

// Students coming in from another branch, transferred or shared: the counselor accepts them (or turns them down),
// then the academic manager puts each one in a batch, and so with a trainer.
export default async function Page() {
  const { actor, isSuper, user } = await requirePage('Student Requests')
  const d = await withTenant(actor, async (tx) => {
    const transfers = can(actor, 'read', 'transfer') ? await listTransfers(tx, actor) : []
    const shares = can(actor, 'read', 'share') ? await listShares(tx, actor) : []
    return { transfers, shares, placeTransfers: actor.branchId ? await transfersToPlace(tx, actor, transfers) : [], batches: actor.branchId ? await hostBatches(tx, actor) : [] }
  })
  const incoming = (r: { direction: string }) => r.direction !== 'out'
  const acceptT = mayAcceptTransfer(actor) && (!!actor.branchId || isSuper), acceptS = mayHostShare(actor) && !!actor.branchId
  const placeT = mayPlaceTransfer(actor) && !!actor.branchId, placeS = mayPlaceShare(actor) && !!actor.branchId
  return <StudentRequestsPanel
    acceptTransfers={acceptT ? d.transfers.filter((r) => incoming(r) && r.status === 'pending') : []}
    acceptShares={acceptS ? d.shares.filter((r) => incoming(r) && r.status === 'pending') : []}
    placeTransfers={placeT ? d.placeTransfers : []}
    placeShares={placeS ? d.shares.filter((r) => incoming(r) && r.status === 'accepted' && !r.batch) : []}
    canAccept={acceptT || acceptS} canDeleteTransfer={can(actor, 'delete', 'transfer')} canDeleteShare={can(actor, 'delete', 'share')} canPlace={placeT || placeS} batches={d.batches} scope={isSuper ? user.branchName : ''} />
}
