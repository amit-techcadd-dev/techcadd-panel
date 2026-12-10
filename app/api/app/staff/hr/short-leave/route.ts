import { phoneShortLeaveAction } from '@/app/hr-face-actions'
import { AppError } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'
import { copyPlace, smallPhoto } from '../photo'

export const dynamic = 'force-dynamic'

// Staff app → Short leave (Dashboard / My HR): "Short leave" saves the time they go out with the location; "I am back"
// a fresh picture too, as at check-in (phoneShortLeaveAction, as the panel's ShortLeaveBox).
// multipart/form-data: action (out | back), lat, lng, accuracy, photo (for back) -> { message, time, awayMins, overstayMins }
export const POST = staffRoute('My HR', async ({ req }) => {
  const form = await req.formData().catch(() => null)
  if (!form) throw new AppError(400, 'Send the location as a form', 'bad_request')
  const action = String(form.get('action') ?? '')
  if (action !== 'out' && action !== 'back') throw new AppError(400, 'Choose going out or back', 'bad_request')
  const fd = new FormData()
  fd.set('action', action)
  copyPlace(form, fd)
  const photo = await smallPhoto(form.get('photo'))
  if (photo) fd.set('photo', photo, 'back.jpg')
  const r = await phoneShortLeaveAction(fd)
  if (!r.ok) throw new AppError(400, r.message)
  return { message: r.message, time: r.time ?? null, awayMins: r.awayMins ?? null, overstayMins: r.overstayMins ?? null }
})
