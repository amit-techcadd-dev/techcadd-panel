import { applyLeaveAction } from '@/app/hr-leave-actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → My HR → Apply for leave, for oneself only (applyLeaveAction, as the panel's LeaveApplyForm on My HR).
// { leaveTypeId, fromDay, toDay, halfDay, reason } -> { days } (working days counted; weekly off and holidays left out)
export const POST = staffRoute('My HR', async ({ req }) => {
  const b = await body(req)
  const str = (v: unknown) => (typeof v === 'string' ? v : '')
  const halfDay = b.halfDay === true
  const fromDay = str(b.fromDay)
  return unwrap(await applyLeaveAction({ userId: null, leaveTypeId: str(b.leaveTypeId) || null, fromDay, toDay: halfDay ? fromDay : str(b.toDay), halfDay, reason: str(b.reason) }))
})
