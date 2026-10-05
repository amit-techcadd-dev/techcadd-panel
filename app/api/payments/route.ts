import { revalidatePath } from 'next/cache'
import { getActor } from '@/lib/auth/current'
import { withTenant } from '@/lib/db/withTenant'
import { MAX_DOC_BYTES } from '@/modules/documents/service'
import { MAX_PROOFS } from '@/modules/fees/plan'
import { recordPaymentWithProof } from '@/modules/fees/service'

export const dynamic = 'force-dynamic'

// Records a payment together with its proof (multipart: the payment's fields and up to three "proof" files), in one
// step: either the payment, its receipt and the proof are all saved, or nothing is.
export async function POST(req: Request) {
  const origin = req.headers.get('origin')
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host')
  if (!origin || !host || new URL(origin).host !== host) return Response.json({ ok: false, error: 'Bad origin' }, { status: 403 })

  const { actor } = await getActor()
  if (Number(req.headers.get('content-length') ?? 0) > MAX_PROOFS * MAX_DOC_BYTES + 256 * 1024) return Response.json({ ok: false, error: 'The proof files are too large (5 MB each at most)' }, { status: 413 })
  try {
    const fd = await req.formData()
    const text = (k: string) => { const v = fd.get(k); return typeof v === 'string' && v.trim() !== '' ? v.trim() : null }
    const num = (k: string) => { const v = text(k); return v && /^\d+$/.test(v) ? Number(v) : null }
    const files = fd.getAll('proof').filter((f): f is File => f instanceof File && f.size > 0)
    const proofs = await Promise.all(files.map(async (f) => ({ fileName: f.name, bytes: Buffer.from(await f.arrayBuffer()) })))
    const r = await withTenant(actor, (tx) => recordPaymentWithProof(tx, actor, {
      registrationId: text('registrationId') ?? '', amount: num('amount') ?? 0, modeId: text('modeId') ?? '', txnRef: text('txnRef'), paidOn: text('paidOn'), remark: text('remark'), paperSlip: text('paperSlip') === '1',
      nextInstallmentDate: text('nextDate'), nextInstallmentAmount: num('nextAmount'),
    }, proofs))
    revalidatePath('/', 'layout')
    return Response.json({ ok: true, receiptNo: r.receipt.receiptNo, balanceAfter: r.balanceAfter })
  } catch (e) {
    const zod = (e as { issues?: { message: string }[] }).issues
    return Response.json({ ok: false, error: zod ? zod.map((i) => i.message).join('; ') : e instanceof Error ? e.message : 'Could not save the payment' }, { status: 400 })
  }
}
