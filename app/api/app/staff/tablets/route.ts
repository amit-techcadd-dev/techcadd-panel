import { withTenant } from '@/lib/db/withTenant'
import { listDevices } from '@/modules/hr/face'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Tablet Requests (as app/(panel)/hr/tablets): every branch's face tablets (the branch picked in the app,
// or all), the ones waiting first, with their code, login, who asked and when they were last seen. Only head office
// accepts, switches off, gives a new password or removes one (setDevice's own rule), so `can.manage` is head office.
export const GET = staffRoute('Tablet Requests', async ({ ctx: { actor, isSuper } }) => {
  const tablets = await withTenant(actor, (tx) => listDevices(tx, actor))
  return plain({ tablets, can: { manage: isSuper } })
})
