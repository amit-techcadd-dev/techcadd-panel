import { setDailyCapacityAction } from '@/app/campus-actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Calendar → Activities a day: { capacity } (setDailyCapacityAction, 1 to 50).
export const POST = staffRoute('Campus Connect', async ({ req }) => {
  const b = await body(req)
  unwrap(await setDailyCapacityAction(Number(b.capacity)))
  return null
})
