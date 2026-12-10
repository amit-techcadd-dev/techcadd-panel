import { markPresentAction } from '@/app/hr-attendance-actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Staff Attendance → mark a day Present, or take the mark back: { userId, day, reason, undo? }
// (markPresentAction: "Mark present" tick, always with a remark; a leave on that day also needs "Approve leaves").
export const POST = staffRoute('Staff Attendance', async ({ req }) => {
  const b = await body(req)
  const str = (v: unknown) => (typeof v === 'string' ? v : '')
  return unwrap(await markPresentAction({ userId: str(b.userId), day: str(b.day), reason: str(b.reason), undo: b.undo === true }))
})
