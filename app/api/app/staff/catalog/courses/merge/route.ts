import { mergeCoursesAction } from '@/app/actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Courses → Merge courses (head office): the same course under different names, kept as one. { keepId,
// mergeIds: [...] } (mergeCoursesAction: courses of one category only; every registration, lead, call, batch and note
// moves to the kept course). Returns { kept, merged, moved }. Cannot be undone.
export const POST = staffRoute('Courses', async ({ req }) => {
  const b = await body(req)
  const ids = Array.isArray(b.mergeIds) ? b.mergeIds.filter((x): x is string => typeof x === 'string') : []
  return unwrap(await mergeCoursesAction(typeof b.keepId === 'string' ? b.keepId : '', ids))
})
