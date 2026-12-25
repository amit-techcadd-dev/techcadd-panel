import { editTimesAction } from '@/app/hr-attendance-actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

const str = (v: unknown) => (typeof v === 'string' ? v : '')
const time = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)

// Staff app → Staff Attendance → Edit times of a day (today or any past day, as the panel's "Edit" and "Edit past day"):
// { userId, day, checkIn ('HH:MM' | null), checkOut ('HH:MM' | null), reason } (editTimesAction: head office, the
// "Edit in / out times" tick or HR who decide corrections; anyone but head office gives a reason, which shows on the
// day). Both times empty clears the day's times.
export const POST = staffRoute('Staff Attendance', async ({ req }) => {
  const b = await body(req)
  unwrap(await editTimesAction({ userId: str(b.userId), day: str(b.day), checkIn: time(b.checkIn), checkOut: time(b.checkOut), reason: str(b.reason) || null }))
  return null
})
