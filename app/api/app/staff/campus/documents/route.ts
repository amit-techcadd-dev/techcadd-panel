import { revalidatePath } from 'next/cache'
import { addDocument, MAX_DOC_BYTES } from '@/modules/campus/service'
import { sniffMime } from '@/modules/documents/service'
import { AppError } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Campus Connect → Documents → Add document: the panel's own step (app/api/campus/document: addDocument,
// which checks Campus Connect → Add). Multipart: title, kind, collegeId ('' = every college), bookingId, and "file"
// (a picture or PDF, 8 MB at most).
export const POST = staffRoute('Campus Connect', async ({ req, ctx: { actor } }) => {
  if (Number(req.headers.get('content-length') ?? 0) > MAX_DOC_BYTES + 64 * 1024) throw new AppError(413, 'The file must be 8 MB or smaller')
  const fd = await req.formData().catch(() => null)
  if (!fd) throw new AppError(400, 'Send the document as a form', 'bad_request')
  const file = fd.get('file')
  if (!(file instanceof File) || !file.size) throw new AppError(400, 'Choose the file')
  const bytes = Buffer.from(await file.arrayBuffer())
  const mime = sniffMime(bytes)
  if (!mime) throw new AppError(400, 'The file must be a picture (JPG, PNG, WebP) or a PDF')
  const get = (k: string) => String(fd.get(k) ?? '')
  try {
    await addDocument(actor, { title: get('title'), kind: get('kind') as never, collegeId: get('collegeId'), bookingId: get('bookingId') }, { fileName: file.name.slice(0, 200).replace(/[\/\r\n"]/g, '_'), mime, bytes })
  } catch (e) {
    // a form mistake, in the words the panel shows
    const zod = (e as { issues?: { message: string }[] }).issues
    if (zod?.[0]) throw new AppError(400, zod[0].message)
    throw e
  }
  revalidatePath('/campus-connect', 'layout'); revalidatePath('/campus')
  return null
})
