import { withTenant } from '@/lib/db/withTenant'
import { appRoute } from '@/modules/portal/app-api'
import { myPortal } from '@/modules/portal/service'

export const dynamic = 'force-dynamic'

// Per enrolment: the fee (total, paid, balance), its receipts, and the certificate's state.
export const GET = appRoute(async ({ ctx: { actor } }) => withTenant(actor, (tx) => myPortal(tx, actor)))
