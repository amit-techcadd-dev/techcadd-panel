import { phoneTapAction } from '@/app/hr-face-actions'
import { AppError } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'
import { copyPlace, smallPhoto } from '../photo'

export const dynamic = 'force-dynamic'

// Staff app → Mark today's attendance (Dashboard / My HR): the panel's own phone flow (phoneTapAction): a fresh
// picture and the phone's location, inside the branch's radius unless a remark says why not (or Work from Home).
// multipart/form-data: action (in | out | wfh), photo (JPEG), lat, lng, accuracy, remark?
// -> { message, result, time, metres }; refused: 400 { error }, code 'need_remark' when a remark would let it through.
export const POST = staffRoute('My HR', async ({ req }) => {
  const form = await req.formData().catch(() => null)
  if (!form) throw new AppError(400, 'Send the picture and the location as a form', 'bad_request')
  const action = String(form.get('action') ?? '')
  if (action !== 'in' && action !== 'out' && action !== 'wfh') throw new AppError(400, 'Choose check in, check out or Work from Home', 'bad_request')
  const fd = new FormData()
  fd.set('action', action === 'wfh' ? 'in' : action)
  if (action === 'wfh') fd.set('wfh', '1')
  const photo = await smallPhoto(form.get('photo'))
  if (photo) fd.set('photo', photo, 'attendance.jpg')
  copyPlace(form, fd)
  const remark = String(form.get('remark') ?? '').trim()
  if (remark) fd.set('remark', remark.slice(0, 300))
  const r = await phoneTapAction(fd)
  if (!r.ok) throw new AppError(400, r.message, r.needRemark ? 'need_remark' : undefined)
  return { message: r.message, result: r.result ?? null, time: r.time ?? null, metres: r.metres ?? null }
})
