import { withTenant } from '@/lib/db/withTenant'
import { MAX_DOC_BYTES } from '@/modules/documents/service'
import { AppError, appRoute } from '@/modules/portal/app-api'
import { myUpload } from '@/modules/portal/service'

export const dynamic = 'force-dynamic'

// Multipart { kind: 'photo' | 'id_proof', file }: the student uploads their photo or Aadhaar card (5 MB at most).
export const POST = appRoute(async ({ req, ctx }) => {
  if (Number(req.headers.get('content-length') ?? Infinity) > MAX_DOC_BYTES + 64 * 1024) throw new AppError(413, 'Files must be 5 MB or smaller')
  const fd = await req.formData().catch(() => null)
  const file = fd?.get('file')
  if (!fd || !(file instanceof File)) throw new AppError(400, 'Choose a file', 'bad_request')
  return withTenant(ctx.actor, async (tx) => myUpload(tx, ctx.actor, String(fd.get('kind') ?? ''), { fileName: file.name, bytes: Buffer.from(await file.arrayBuffer()) }))
})
