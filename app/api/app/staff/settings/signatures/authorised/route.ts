import { revalidatePath } from 'next/cache'
import { withTenant } from '@/lib/db/withTenant'
import { MAX_SIGNATURE_BYTES, setAuthorisedSignature } from '@/modules/catalog/categories'
import { AppError } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Settings → Certificates → the authorised signatory: multipart name, title and (optional) `file` — the
// signature image, PNG or JPG, 5 MB at most — as the panel's /api/signatures `target=authorised` takes it
// (setAuthorisedSignature, the “Letters & certificates” tick). Without a file the name and title change, keeping the image.
export const POST = staffRoute('Settings', async ({ req, ctx: { actor } }) => {
  if (Number(req.headers.get('content-length') ?? 0) > MAX_SIGNATURE_BYTES + 64 * 1024) throw new AppError(413, 'The signature image must be 5 MB or smaller')
  const fd = await req.formData().catch(() => null)
  if (!fd) throw new AppError(400, 'Send the details as a form', 'bad_request')
  const f = fd.get('file')
  const bytes = f instanceof File && f.size ? Buffer.from(await f.arrayBuffer()) : null
  await withTenant(actor, (tx) => setAuthorisedSignature(tx, actor, { bytes, name: String(fd.get('name') ?? ''), title: String(fd.get('title') ?? '') }))
  revalidatePath('/', 'layout')
  return null
})
