import { removeMasterClassAction, saveMasterClassAction } from '@/app/master-class-actions'
import type { McInput } from '@/modules/masterclasses/service'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Changes a master class (its maker's branch, with the tick): the same fields as a new one.
export const PATCH = staffRoute<{ id: string }>('Master Classes', async ({ req, params }) => {
  unwrap(await saveMasterClassAction(params.id, (await body(req)) as McInput))
})

export const DELETE = staffRoute<{ id: string }>('Master Classes', async ({ params }) => {
  unwrap(await removeMasterClassAction(params.id))
})
