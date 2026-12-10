import { decideBookingAction } from '@/app/campus-actions'
import { AppError, body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

const ACTIONS = ['review', 'approve', 'confirm', 'reject', 'reschedule', 'reopen', 'assign', 'complete', 'cancel'] as const
const str = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v))

// Staff app → a booking's buttons (the panel's booking dialog: decideBookingAction, which checks the tick each one
// needs and tells the college): { action: review | approve | confirm | reject | reschedule | reopen | assign | complete
// | cancel, date (YYYY-MM-DD), time (morning | afternoon | full_day), branchId, assignedTo, note (needed to reject),
// attended }.
export const POST = staffRoute<{ id: string }>('Campus Connect', async ({ req, params }) => {
  const b = await body(req)
  const action = ACTIONS.find((a) => a === b.action)
  if (!action) throw new AppError(400, 'Choose what to do with the booking', 'bad_request')
  const r = unwrap(await decideBookingAction(params.id, { action, date: str(b.date), time: str(b.time) as never, branchId: str(b.branchId), assignedTo: str(b.assignedTo), note: str(b.note), attended: str(b.attended) }))
  return r ? { collegeId: r.collegeId } : null
})
