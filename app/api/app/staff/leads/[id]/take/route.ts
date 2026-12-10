import { takeLeadAction } from '@/app/actions'
import { unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app: Leads → Take: a lead nobody holds yet goes into the person's My Leads (the Leads page's hand button).
export const POST = staffRoute<{ id: string }>('Leads', async ({ params }) => unwrap(await takeLeadAction(params.id)))
