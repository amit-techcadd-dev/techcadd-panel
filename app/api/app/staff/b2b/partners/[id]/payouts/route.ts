import { revalidatePath } from 'next/cache'
import { recordPayout } from '@/modules/b2b/service'
import { sniffMime } from '@/modules/documents/service'
import { AppError } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'
const MAX = 5 * 1024 * 1024

// Staff app → Record a payout to a partner, with its proof: the panel's own step (app/api/b2b/payout: recordPayout,
// which checks B2B → Payout). Multipart: amount (rupees), forMonth (YYYY-MM), paidOn (YYYY-MM-DD), mode, txnRef, note,
// and "file" (a picture or PDF, 5 MB at most).
export const POST = staffRoute<{ id: string }>('B2B Partners', async ({ req, ctx: { actor }, params }) => {
  if (Number(req.headers.get('content-length') ?? 0) > MAX + 64 * 1024) throw new AppError(413, 'The proof must be 5 MB or smaller')
  const fd = await req.formData().catch(() => null)
  if (!fd) throw new AppError(400, 'Send the payout as a form', 'bad_request')
  const file = fd.get('file')
  let proof: { fileName: string; mime: string; bytes: Buffer } | null = null
  if (file instanceof File && file.size) {
    if (file.size > MAX) throw new AppError(413, 'The proof must be 5 MB or smaller')
    const bytes = Buffer.from(await file.arrayBuffer())
    const mime = sniffMime(bytes)
    if (!mime) throw new AppError(400, 'The proof must be a picture (JPG, PNG, WebP) or a PDF')
    proof = { fileName: file.name.slice(0, 200).replace(/[\/\r\n"]/g, '_'), mime, bytes }
  }
  const get = (k: string) => String(fd.get(k) ?? '')
  try {
    await recordPayout(actor, { partnerId: params.id, amount: get('amount'), forMonth: get('forMonth'), paidOn: get('paidOn'), mode: get('mode'), txnRef: get('txnRef'), note: get('note') }, proof)
  } catch (e) {
    // a form mistake, in the words the panel shows
    const zod = (e as { issues?: { message: string }[] }).issues
    if (zod?.[0]) throw new AppError(400, zod[0].message)
    throw e
  }
  revalidatePath('/b2b'); revalidatePath('/partner')
  return null
})
