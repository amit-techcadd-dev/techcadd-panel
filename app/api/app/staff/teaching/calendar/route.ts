import { teachingCalendarAction } from '@/app/actions'
import { unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'
import { CLASS_PAGES, needPage } from '../_lib'

export const dynamic = 'force-dynamic'

// ?month=YYYY-MM: classes held, classes coming up and tests across this person's batches (a manager: the branch's).
export const GET = staffRoute(null, async ({ ctx, url }) => {
  needPage(ctx, CLASS_PAGES)
  return plain(unwrap(await teachingCalendarAction(url.searchParams.get('month') ?? '')))
})
