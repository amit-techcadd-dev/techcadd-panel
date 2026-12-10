import { saveClassAction } from '@/app/actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'
import { CLASS_PAGES, ids, needPage, text, textOrNull } from '../../../_lib'

export const dynamic = 'force-dynamic'

// The day's class in one save (saveClassAction): { date, marks: [{ registrationId, present, leave? }], topicIds,
// extra?, forStudents?: [registrationId] (the topics taught only to them) }. Returns the day's roster.
export const POST = staffRoute<{ id: string }>(null, async ({ ctx, req, params }) => {
  needPage(ctx, CLASS_PAGES)
  const b = await body(req)
  const marks = (Array.isArray(b.marks) ? b.marks : []).slice(0, 500).map((m: Record<string, unknown>) => ({ registrationId: text(m?.registrationId), present: m?.present === true, leave: m?.leave === true }))
  return plain(unwrap(await saveClassAction(params.id, text(b.date), marks, ids(b.topicIds), textOrNull(b.extra), Array.isArray(b.forStudents) ? ids(b.forStudents) : null)))
})
