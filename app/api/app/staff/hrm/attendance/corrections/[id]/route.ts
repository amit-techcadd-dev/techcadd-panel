import { decideCorrectionAction } from '@/app/hr-correction-actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Staff Attendance → an attendance correction: { approve: boolean, note? } (decideCorrectionAction: the
// "Corrections" tick, never one's own; turning down needs a note). Returns { day }.
export const POST = staffRoute<{ id: string }>('Staff Attendance', async ({ req, params }) => {
  const b = await body(req)
  return unwrap(await decideCorrectionAction({ id: params.id, approve: b.approve === true, note: typeof b.note === 'string' ? b.note : null }))
})
