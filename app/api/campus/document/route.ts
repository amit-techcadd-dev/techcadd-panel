import { revalidatePath } from 'next/cache'
import { getActor } from '@/lib/auth/current'
import { userMessage } from '@/lib/errors'
import { sniffMime } from '@/modules/documents/service'
import { addDocument, MAX_DOC_BYTES } from '@/modules/campus/service'

export const dynamic = 'force-dynamic'

// A document for a college, or for every college (multipart: title, kind, collegeId, bookingId, file).
export async function POST(req: Request) {
  const origin = req.headers.get('origin'), host = req.headers.get('x-forwarded-host') ?? req.headers.get('host')
  if (!origin || !host || new URL(origin).host !== host) return Response.json({ ok: false, error: 'Bad origin' }, { status: 403 })
  if (Number(req.headers.get('content-length') ?? Infinity) > MAX_DOC_BYTES + 64 * 1024) return Response.json({ ok: false, error: 'The file must be 8 MB or smaller' }, { status: 413 })
  const { actor } = await getActor()
  try {
    const fd = await req.formData()
    const file = fd.get('file')
    if (!(file instanceof File) || !file.size) return Response.json({ ok: false, error: 'Choose the file' }, { status: 400 })
    const bytes = Buffer.from(await file.arrayBuffer())
    const mime = sniffMime(bytes)
    if (!mime) return Response.json({ ok: false, error: 'The file must be a picture (JPG, PNG, WebP) or a PDF' }, { status: 400 })
    const get = (k: string) => String(fd.get(k) ?? '')
    await addDocument(actor, { title: get('title'), kind: get('kind') as never, collegeId: get('collegeId'), bookingId: get('bookingId') }, { fileName: file.name.slice(0, 200).replace(/[\/\r\n"]/g, '_'), mime, bytes })
    revalidatePath('/campus-connect', 'layout'); revalidatePath('/campus')
    return Response.json({ ok: true })
  } catch (e) {
    const zod = (e as { issues?: { message: string }[] }).issues
    return Response.json({ ok: false, error: zod?.[0]?.message ?? userMessage(e, 'Could not add the document') }, { status: 400 })
  }
}
