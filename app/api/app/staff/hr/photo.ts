// The picture the app sends with a check-in / check-out / "I am back". The app makes it a 720 px JPEG before sending (as
// the panel's own phone flow sends a 640 px frame); the action then checks it exactly as for the panel (1 MB at most).
import 'server-only'
import { AppError } from '@/modules/portal/app-api'

const MAX_IN = 15 * 1024 * 1024

export async function smallPhoto(file: FormDataEntryValue | null): Promise<Blob | null> {
  if (!(file instanceof Blob) || !file.size) return null
  if (file.size > MAX_IN) throw new AppError(400, 'The picture is too large. Please try again.')
  return file
}

/** lat / lng / accuracy from the app's form, copied as they came (the action checks them). */
export function copyPlace(from: FormData, to: FormData) {
  for (const k of ['lat', 'lng', 'accuracy'] as const) { const v = from.get(k); if (typeof v === 'string') to.set(k, v) }
}
