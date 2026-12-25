import { askClassTimeAction, askCourseCompleteAction, askTrainerChangeAction } from '@/app/actions'
import { AppError, body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'
import { needPage, text, textOrNull } from '../../../_lib'

export const dynamic = 'force-dynamic'

// The batch's trainer asks about a student: { kind: 'time', registrationId, start: 'HH:MM', minutes, days?, note? }
// (the counselor approves a new class time) or { kind: 'complete', registrationId } (checks attendance, syllabus and
// project; the error lists what is missing) or { kind: 'change', registrationId, note? } (asks the academic manager to
// move the student to another trainer; their attendance and syllabus stay).
export const POST = staffRoute<{ id: string }>(null, async ({ ctx, req, params }) => {
  needPage(ctx, ['My Classes'])
  const b = await body(req)
  if (b.kind === 'time') {
    unwrap(await askClassTimeAction({ batchId: params.id, registrationId: text(b.registrationId), start: text(b.start), minutes: Number(b.minutes), days: b.days == null || b.days === '' ? null : Number(b.days), note: textOrNull(b.note) }))
    return null
  }
  if (b.kind === 'complete') { unwrap(await askCourseCompleteAction(params.id, text(b.registrationId))); return null }
  if (b.kind === 'change') { unwrap(await askTrainerChangeAction(params.id, text(b.registrationId), textOrNull(b.note))); return null }
  throw new AppError(400, 'Unknown request', 'bad_request')
})
