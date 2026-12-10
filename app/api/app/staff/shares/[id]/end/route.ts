import { endShareAction } from '@/app/actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'
import { str } from '../../../transfers/access'

export const dynamic = 'force-dynamic'

// { reason }: either branch ends an accepted share; the student leaves the host's batch.
export const POST = staffRoute<{ id: string }>('Shared Students', async ({ req, params }) => {
  unwrap(await endShareAction(params.id, str((await body(req)).reason)))
})
