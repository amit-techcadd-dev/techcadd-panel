import { setClassHolidayAction, setStandInAction } from '@/app/actions'
import { AppError, body, unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'
import type { HolidayScope } from '@/modules/academics/class-days'
import { CLASS_PAGES, needPage, text, textOrNull } from '../../../_lib'

export const dynamic = 'force-dynamic'

// A class day's exception (with its tick): { kind: 'holiday', day, scope: batch | branch | all, remark } or
// { kind: 'standin', day, trainerId (null: none again), note? }.
export const POST = staffRoute<{ id: string }>(null, async ({ ctx, req, params }) => {
  needPage(ctx, CLASS_PAGES)
  const b = await body(req)
  if (b.kind === 'holiday') return plain(unwrap(await setClassHolidayAction({ batchId: params.id, day: text(b.day), scope: text(b.scope) as HolidayScope, remark: text(b.remark) })) ?? null)
  if (b.kind === 'standin') return plain(unwrap(await setStandInAction({ batchId: params.id, day: text(b.day), trainerId: textOrNull(b.trainerId), note: textOrNull(b.note) })) ?? null)
  throw new AppError(400, 'Unknown change', 'bad_request')
})
