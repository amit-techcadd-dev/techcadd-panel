import { loadRosterAction } from '@/app/actions'
import { todayIST } from '@/lib/ist'
import { unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'
import { CLASS_PAGES, day, needPage } from '../../../_lib'

export const dynamic = 'force-dynamic'

// The batch's students with ?date='s attendance (today when not given), the day's holiday / stand-in, and each
// student's attendance over the course, scores and capstone (loadRosterAction).
export const GET = staffRoute<{ id: string }>(null, async ({ ctx, params, url }) => {
  needPage(ctx, [...CLASS_PAGES, 'Batches'])
  return plain(unwrap(await loadRosterAction(params.id, day(url.searchParams.get('date')) ?? todayIST())))
})
