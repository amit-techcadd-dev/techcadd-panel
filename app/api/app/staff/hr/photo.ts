// The picture the app sends with a check-in / check-out / "I am back". A phone camera's picture is several MB, while
// the panel's own phone flow sends a 640 px frame and the server keeps at most 1 MB: so it is turned the right way up
// and made 720 px JPEG here (sharp, which Next ships), and the action then checks it exactly as for the panel.
import 'server-only'
import { AppError } from '@/modules/portal/app-api'

const MAX_IN = 15 * 1024 * 1024

export async function smallPhoto(file: FormDataEntryValue | null): Promise<Blob | null> {
  if (!(file instanceof Blob) || !file.size) return null
  if (file.size > MAX_IN) throw new AppError(400, 'The picture is too large. Please try again.')
  try {
    const { default: sharp } = await import('sharp')
    const out = await sharp(Buffer.from(await file.arrayBuffer())).rotate().resize(720, 720, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 72 }).toBuffer()
    return new Blob([new Uint8Array(out)], { type: 'image/jpeg' })
  } catch {
    // no sharp on this server, or not a picture it can read: sent as it came (the action refuses it past 1 MB)
    return file
  }
}

/** lat / lng / accuracy from the app's form, copied as they came (the action checks them). */
export function copyPlace(from: FormData, to: FormData) {
  for (const k of ['lat', 'lng', 'accuracy'] as const) { const v = from.get(k); if (typeof v === 'string') to.set(k, v) }
}
