import { setModuleCoveredAction, setTopicCoveredAction, setTopicsCoveredAction } from '@/app/actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'
import { CLASS_PAGES, day, ids, needPage, text } from '../../../_lib'

export const dynamic = 'force-dynamic'

// The batch's syllabus, whole batch: { topicId, coveredOn } one tick (null: untick); { topicIds, coveredOn } bulk
// (locked topics are left as they are; returns { changed, locked }); { module: [topicId] } a whole module done today.
export const POST = staffRoute<{ id: string }>(null, async ({ ctx, req, params }) => {
  needPage(ctx, CLASS_PAGES)
  const b = await body(req)
  if (Array.isArray(b.module)) return plain(unwrap(await setModuleCoveredAction(params.id, ids(b.module))) ?? null)
  if (Array.isArray(b.topicIds)) return plain(unwrap(await setTopicsCoveredAction(params.id, ids(b.topicIds), day(b.coveredOn))) ?? null)
  return plain(unwrap(await setTopicCoveredAction(params.id, text(b.topicId), day(b.coveredOn))) ?? null)
})
