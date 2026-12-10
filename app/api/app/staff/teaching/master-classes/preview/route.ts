import { previewMasterClassAction } from '@/app/master-class-actions'
import type { McFilterInput } from '@/modules/masterclasses/service'
import { body, unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// How many students a filter picks: { branchIds, courseIds, trainerIds, statuses } → { total, sample }.
export const POST = staffRoute('Master Classes', async ({ req }) => plain(unwrap(await previewMasterClassAction((await body(req)) as McFilterInput)) ?? null))
