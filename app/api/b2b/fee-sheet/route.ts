import { revalidatePath } from 'next/cache'
import { getActor } from '@/lib/auth/current'
import { userMessage } from '@/lib/errors'
import { FEE_SHEET_MAX, removeFeeSheet, saveFeeSheet } from '@/modules/b2b/service'

export const dynamic = 'force-dynamic'

const sameOrigin = (req: Request) => {
  const origin = req.headers.get('origin'), host = req.headers.get('x-forwarded-host') ?? req.headers.get('host')
  return !!origin && !!host && new URL(origin).host === host
}
const failed = (e: unknown, fallback: string) => {
  const zod = (e as { issues?: { message: string }[] }).issues
  return Response.json({ ok: false, error: zod?.[0]?.message ?? userMessage(e, fallback) }, { status: 400 })
}

// A B2B partner's fee sheet (B2B "Edit partners"): POST multipart partnerId + file (PDF or .docx) gives or replaces it,
// DELETE ?partner=<id> takes it away. The partner sees it in their portal.
export async function POST(req: Request) {
  if (!sameOrigin(req)) return Response.json({ ok: false, error: 'Bad origin' }, { status: 403 })
  if (Number(req.headers.get('content-length') ?? Infinity) > FEE_SHEET_MAX + 64 * 1024) return Response.json({ ok: false, error: 'The file must be 10 MB or smaller' }, { status: 413 })
  const { actor } = await getActor()
  try {
    const fd = await req.formData()
    const file = fd.get('file')
    if (!(file instanceof File) || !file.size) return Response.json({ ok: false, error: 'Choose the PDF or Word file' }, { status: 400 })
    const r = await saveFeeSheet(actor, String(fd.get('partnerId') ?? ''), { name: file.name, bytes: Buffer.from(await file.arrayBuffer()) })
    revalidatePath('/b2b'); revalidatePath('/partner')
    return Response.json({ ok: true, ...r })
  } catch (e) { return failed(e, 'Could not save the fee sheet') }
}

export async function DELETE(req: Request) {
  if (!sameOrigin(req)) return Response.json({ ok: false, error: 'Bad origin' }, { status: 403 })
  const { actor } = await getActor()
  try {
    await removeFeeSheet(actor, new URL(req.url).searchParams.get('partner') ?? '')
    revalidatePath('/b2b'); revalidatePath('/partner')
    return Response.json({ ok: true })
  } catch (e) { return failed(e, 'Could not remove the fee sheet') }
}
