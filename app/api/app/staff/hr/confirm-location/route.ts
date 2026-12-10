import { confirmLocationAction } from '@/app/hr-face-actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → My HR → "I am at the branch": a card tap counts only once confirmed from the employee's own phone within
// 15 minutes, inside the branch's radius (confirmLocationAction, as the panel's ConfirmLocationCard).
// { lat, lng, accuracy? } -> the action's data ({ metres })
export const POST = staffRoute('My HR', async ({ req }) => {
  const b = await body(req)
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : NaN)
  return unwrap(await confirmLocationAction({ lat: num(b.lat), lng: num(b.lng), accuracy: typeof b.accuracy === 'number' ? b.accuracy : null }))
})
