import { revalidatePath } from 'next/cache'
import { getActor } from '@/lib/auth/current'
import { userMessage } from '@/lib/errors'
import { sniffMime } from '@/modules/documents/service'
import { recordPayout } from '@/modules/b2b/service'

export const dynamic = 'force-dynamic'
const MAX = 5 * 1024 * 1024

// A payout to a B2B partner with its proof (multipart: partnerId, amount, forMonth, paidOn, mode, txnRef, note, file).
export async function POST(req: Request) {
  const origin = req.headers.get('origin'), host = req.headers.get('x-forwarded-host') ?? req.headers.get('host')
  if (!origin || !host || new URL(origin).host !== host) return Response.json({ ok: false, error: 'Bad origin' }, { status: 403 })
  if (Number(req.headers.get('content-length') ?? Infinity) > MAX + 64 * 1024) return Response.json({ ok: false, error: 'The proof must be 5 MB or smaller' }, { status: 413 })
  const { actor } = await getActor()
  try {
    const fd = await req.formData()
    const file = fd.get('file')
    let proof: { fileName: string; mime: string; bytes: Buffer } | null = null
    if (file instanceof File && file.size) {
      const bytes = Buffer.from(await file.arrayBuffer())
      const mime = sniffMime(bytes)
      if (!mime) return Response.json({ ok: false, error: 'The proof must be a picture (JPG, PNG, WebP) or a PDF' }, { status: 400 })
      proof = { fileName: file.name.slice(0, 200).replace(/[\/\r\n"]/g, '_'), mime, bytes }
    }
    const get = (k: string) => String(fd.get(k) ?? '')
    await recordPayout(actor, { partnerId: get('partnerId'), amount: get('amount'), forMonth: get('forMonth'), paidOn: get('paidOn'), mode: get('mode'), txnRef: get('txnRef'), note: get('note') }, proof)
    revalidatePath('/b2b'); revalidatePath('/partner')
    return Response.json({ ok: true })
  } catch (e) {
    const zod = (e as { issues?: { message: string }[] }).issues
    return Response.json({ ok: false, error: zod?.[0]?.message ?? userMessage(e, 'Could not record the payout') }, { status: 400 })
  }
}
