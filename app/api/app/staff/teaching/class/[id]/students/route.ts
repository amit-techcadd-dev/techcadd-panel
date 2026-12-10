import { batchStudentSyllabusAction, setStudentsTopicsAction, setStudentTopicsAction } from '@/app/actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'
import { CLASS_PAGES, day, ids, needPage, text } from '../../../_lib'

export const dynamic = 'force-dynamic'

// Each student's own syllabus (of their own course): what the trainer ticked for them, and what they confirmed.
export const GET = staffRoute<{ id: string }>(null, async ({ ctx, params }) => {
  needPage(ctx, CLASS_PAGES)
  return plain(unwrap(await batchStudentSyllabusAction(params.id)))
})

// { registrationId, topicIds, coveredOn } for one student, or { registrationIds, topicIds, coveredOn } the same topics
// for several (returns { students, failed, reason }). coveredOn null: not taught.
export const POST = staffRoute<{ id: string }>(null, async ({ ctx, req, params }) => {
  needPage(ctx, CLASS_PAGES)
  const b = await body(req)
  if (Array.isArray(b.registrationIds)) return plain(unwrap(await setStudentsTopicsAction(params.id, ids(b.registrationIds), ids(b.topicIds), day(b.coveredOn))) ?? null)
  return plain(unwrap(await setStudentTopicsAction(params.id, text(b.registrationId), ids(b.topicIds), day(b.coveredOn))) ?? null)
})
