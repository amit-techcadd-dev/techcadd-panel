import { standInTrainersAction } from '@/app/actions'
import { unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'
import { CLASS_PAGES, needPage } from '../_lib'

export const dynamic = 'force-dynamic'

// The trainers a stand-in can be picked from (with the Stand-in trainer tick).
export const GET = staffRoute(null, async ({ ctx }) => {
  needPage(ctx, CLASS_PAGES)
  return plain(unwrap(await standInTrainersAction()))
})
