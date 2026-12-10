import { can } from '@/lib/auth/permissions'
import { withTenant } from '@/lib/db/withTenant'
import { listTransfers, mayAcceptTransfer, mayPlaceTransfer, transfersToPlace } from '@/modules/registrations/transfer'
import { hostBatches, listShares, mayHostShare, mayPlaceShare } from '@/modules/registrations/shares'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Student Requests: students coming in from another branch (transferred or shared), as the panel's page
// lists them: to accept (the counselor) and, once accepted, to put in a batch (the academic manager).
export const GET = staffRoute('Student Requests', async ({ ctx: { actor, isSuper } }) => {
  const d = await withTenant(actor, async (tx) => {
    const transfers = can(actor, 'read', 'transfer') ? await listTransfers(tx, actor) : []
    const shares = can(actor, 'read', 'share') ? await listShares(tx, actor) : []
    return { transfers, shares, placeTransfers: actor.branchId ? await transfersToPlace(tx, actor, transfers) : [], batches: actor.branchId ? await hostBatches(tx, actor) : [] }
  })
  const incoming = (r: { direction: string }) => r.direction !== 'out'
  const acceptT = mayAcceptTransfer(actor) && (!!actor.branchId || isSuper), acceptS = mayHostShare(actor) && !!actor.branchId
  const placeT = mayPlaceTransfer(actor) && !!actor.branchId, placeS = mayPlaceShare(actor) && !!actor.branchId
  return plain({
    acceptTransfers: acceptT ? d.transfers.filter((r) => incoming(r) && r.status === 'pending') : [],
    acceptShares: acceptS ? d.shares.filter((r) => incoming(r) && r.status === 'pending') : [],
    placeTransfers: placeT ? d.placeTransfers : [],
    placeShares: placeS ? d.shares.filter((r) => incoming(r) && r.status === 'accepted' && !r.batch) : [],
    batches: d.batches,
    can: { accept: acceptT || acceptS, place: placeT || placeS, deleteTransfer: can(actor, 'delete', 'transfer'), deleteShare: can(actor, 'delete', 'share') },
  })
})
