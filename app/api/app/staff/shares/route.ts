import { askShareAction } from '@/app/actions'
import { withTenant } from '@/lib/db/withTenant'
import { transferTargets } from '@/modules/registrations/transfer'
import { hostBatches, listShares, mayAskShare, mayHostShare, mayPlaceShare } from '@/modules/registrations/shares'
import { body, unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'
import { str } from '../transfers/access'

export const dynamic = 'force-dynamic'

// Staff app → Class Requests (Shared Students): students this branch sends to another for some classes and those it
// hosts, as the panel's page lists them, with the same flags, the host batches and the branches a request can go to.
export const GET = staffRoute('Shared Students', async ({ ctx: { actor, ok, isSuper } }) => {
  const d = await withTenant(actor, async (tx) => ({ rows: await listShares(tx, actor), batches: actor.branchId ? await hostBatches(tx, actor) : [] }))
  const ask = mayAskShare(actor) && (!!actor.branchId || isSuper) && !actor.ownOnly
  return plain({
    rows: d.rows, batches: d.batches,
    branches: ask ? await transferTargets(actor) : [],
    can: { host: mayHostShare(actor) && !!actor.branchId, place: mayPlaceShare(actor) && !!actor.branchId, ask: mayAskShare(actor), request: ask, delete: ok('delete', 'share') },
  })
})

// { registrationId, toBranchId, mode: classroom|online, schedule?, note }: the home branch asks (the panel's class request form).
export const POST = staffRoute('Shared Students', async ({ req }) => {
  const b = await body(req)
  return { id: unwrap(await askShareAction({ registrationId: str(b.registrationId), toBranchId: str(b.toBranchId), mode: b.mode === 'online' ? 'online' : 'classroom', schedule: str(b.schedule) || null, note: str(b.note) })) }
})
