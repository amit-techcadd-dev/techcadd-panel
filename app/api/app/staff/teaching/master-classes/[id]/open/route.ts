import { setMasterClassOpenAction } from '@/app/master-class-actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// { open }: booking open, or closed.
export const POST = staffRoute<{ id: string }>('Master Classes', async ({ req, params }) => {
  unwrap(await setMasterClassOpenAction(params.id, (await body(req)).open === true))
})
