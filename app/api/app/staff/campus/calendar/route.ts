import { masterCalendarAction, setBlockedDateAction } from '@/app/campus-actions'
import { todayIST } from '@/lib/ist'
import { AppError, body, unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

const DAY = /^\d{4}-\d{2}-\d{2}$/

// Staff app → Campus Connect → Calendar, one month (masterCalendarAction): its bookings, seminars, closed dates and the
// activities a day. ?month=YYYY-MM (this month by default).
export const GET = staffRoute('Campus Connect', async ({ url }) => {
  const m = url.searchParams.get('month') ?? ''
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(m) ? m : todayIST().slice(0, 7)
  return plain({ month, ...unwrap(await masterCalendarAction(month))! })
})

// Staff app → Calendar → Close a date ({ day, reason }) or open it again ({ day, reason: null }) (setBlockedDateAction).
export const POST = staffRoute('Campus Connect', async ({ req }) => {
  const b = await body(req)
  const day = typeof b.day === 'string' ? b.day : ''
  if (!DAY.test(day)) throw new AppError(400, 'Choose the date', 'bad_request')
  unwrap(await setBlockedDateAction(day, typeof b.reason === 'string' ? b.reason : null))
  return null
})
