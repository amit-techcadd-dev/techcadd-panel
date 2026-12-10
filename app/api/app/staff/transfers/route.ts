import { requestTransferAction } from '@/app/actions'
import { withTenant } from '@/lib/db/withTenant'
import { listTransfers, mayAcceptTransfer, mayRequestTransfer, transferTargets } from '@/modules/registrations/transfer'
import { body, unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'
import { str } from './access'

export const dynamic = 'force-dynamic'

// Staff app → Transfer Requests: students leaving this branch (asked here) and coming in (accepted here), as the
// panel's Transfers page lists them, with the same flags (accept, cancel, delete) and the branches a request can go to.
export const GET = staffRoute('Transfers', async ({ ctx: { actor, ok, isSuper } }) => {
  const rows = await withTenant(actor, (tx) => listTransfers(tx, actor))
  return plain({
    rows,
    branches: mayRequestTransfer(actor) && (actor.branchId || isSuper) ? await transferTargets(actor) : [],
    can: { accept: mayAcceptTransfer(actor) && (!!actor.branchId || isSuper), cancel: mayRequestTransfer(actor), delete: ok('delete', 'transfer'), request: mayRequestTransfer(actor) && (!!actor.branchId || isSuper) },
  })
})

// { registrationId, toBranchId, reason }: the branch the student leaves asks to move them (the panel's transfer form).
export const POST = staffRoute('Transfers', async ({ req }) => {
  const b = await body(req)
  return { id: unwrap(await requestTransferAction({ registrationId: str(b.registrationId), toBranchId: str(b.toBranchId), reason: str(b.reason) })) }
})
