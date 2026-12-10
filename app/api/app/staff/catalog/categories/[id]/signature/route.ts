import { revalidatePath } from 'next/cache'
import { withTenant } from '@/lib/db/withTenant'
import { MAX_SIGNATURE_BYTES, setCategorySignature, signatureImage } from '@/modules/catalog/categories'
import { AppError } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Course Categories → the category head's signature as it is stored (a data: URL, or null), to preview.
export const GET = staffRoute<{ id: string }>('Course Categories', async ({ ctx: { actor }, params }) =>
  plain({ image: await withTenant(actor, (tx) => signatureImage(tx, { departmentId: params.id })).catch(() => null) }))

// Staff app → Course Categories → upload the head's signature: multipart `file` (PNG or JPG, 5 MB at most), as the
// panel's /api/signatures `target=category` takes it (setCategorySignature: head office any category; a branch only its
// own one still waiting for approval).
export const POST = staffRoute<{ id: string }>('Course Categories', async ({ req, ctx: { actor }, params }) => {
  if (Number(req.headers.get('content-length') ?? 0) > MAX_SIGNATURE_BYTES + 64 * 1024) throw new AppError(413, 'The signature image must be 5 MB or smaller')
  const fd = await req.formData().catch(() => null)
  const f = fd?.get('file')
  if (!(f instanceof File) || !f.size) throw new AppError(400, 'Choose the signature image')
  const bytes = Buffer.from(await f.arrayBuffer())
  await withTenant(actor, (tx) => setCategorySignature(tx, actor, params.id, bytes))
  revalidatePath('/', 'layout')
  return null
})
