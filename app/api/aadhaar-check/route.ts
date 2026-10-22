import { getActor } from '@/lib/auth/current'
import { can } from '@/lib/auth/permissions'
import { MAX_DOC_BYTES, mayAcceptCard, sniffMime } from '@/modules/documents/service'
import { checkAadhaarCard } from '@/modules/people/aadhaar-card'
import { cleanAadhaar } from '@/modules/people/aadhaar'

export const dynamic = 'force-dynamic'

// The registration form checks the Aadhaar card as soon as it is chosen, against the details typed so far (the
// student is not saved yet). Nothing is stored here: the upload after registering checks the card again.
// Multipart: file, firstName, lastName, dob, aadhaar.
export async function POST(req: Request) {
  const origin = req.headers.get('origin')
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host')
  if (!origin || !host || new URL(origin).host !== host) return Response.json({ ok: false, error: 'Bad origin' }, { status: 403 })
  const { actor } = await getActor()
  if (!can(actor, 'create', 'registration')) return Response.json({ ok: false, error: 'Forbidden' }, { status: 403 })
  if (Number(req.headers.get('content-length') ?? Infinity) > MAX_DOC_BYTES + 64 * 1024) return Response.json({ ok: false, error: 'Files must be 5 MB or smaller' }, { status: 413 })
  const fd = await req.formData()
  const file = fd.get('file')
  if (!(file instanceof File)) return Response.json({ ok: false, error: 'Choose a file' }, { status: 400 })
  const bytes = Buffer.from(await file.arrayBuffer())
  const mime = sniffMime(bytes)
  if (!mime) return Response.json({ ok: false, error: 'Only PDF, JPG, PNG or WebP files can be uploaded' }, { status: 400 })
  const text = (k: string) => String(fd.get(k) ?? '').trim().slice(0, 100)
  const dob = /^\d{4}-\d{2}-\d{2}$/.test(text('dob')) ? text('dob') : null
  const aadhaar = cleanAadhaar(text('aadhaar'))
  const check = checkAadhaarCard(bytes, mime, { firstName: text('firstName'), lastName: text('lastName') || null, dob, aadhaarLast4: aadhaar.length === 12 ? aadhaar.slice(-4) : null })
  return Response.json({ ok: true, check, canAccept: mayAcceptCard(actor) })
}
