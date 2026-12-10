import { batchTeachingAction } from '@/app/actions'
import { unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'
import { CLASS_PAGES, day, needPage } from '../../_lib'

export const dynamic = 'force-dynamic'

// One batch's teaching (batchTeachingAction): its syllabus with what is covered, its tests with every student's marks.
// ?day= the day a stand-in takes the class (they may open the batch only on that day).
export const GET = staffRoute<{ id: string }>(null, async ({ ctx, params, url }) => {
  needPage(ctx, CLASS_PAGES)
  return plain(unwrap(await batchTeachingAction(params.id, day(url.searchParams.get('day')))))
})
