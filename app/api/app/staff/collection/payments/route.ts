import { revalidatePath } from 'next/cache'
import { branchEmailBlock } from '@/lib/config/store'
import { withTenant } from '@/lib/db/withTenant'
import { MAX_DOC_BYTES } from '@/modules/documents/service'
import { MAX_PROOFS, MAX_SLIPS } from '@/modules/fees/plan'
import { recordPaymentWithProof } from '@/modules/fees/service'
import { loginAfterFirstPayment } from '@/modules/users/student-login'
import { AppError } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Record payment: the panel's own payment step (app/api/payments) for the app's token. Multipart: the
// payment's fields (registrationId, amount in paise, modeId, paidOn, txnRef, remark, paperSlip=1, nextDate, nextAmount
// in paise) with one "proof" file (online payments and cheques) and, for a paper slip given at the desk, one "slip"
// file. The payment, its receipt and the files are saved together, or nothing is. Fees → Add is checked by the service.
export const POST = staffRoute('Collection', async ({ req, ctx: { actor } }) => {
  const blocked = await branchEmailBlock(actor) // the branch's own mail server comes first
  if (blocked) throw new AppError(409, blocked, 'branch_email')
  const len = req.headers.get('content-length')
  if (len && Number(len) > (MAX_PROOFS + MAX_SLIPS) * MAX_DOC_BYTES + 256 * 1024) throw new AppError(413, 'The proof files are too large (5 MB each at most)')
  const fd = await req.formData().catch(() => null)
  if (!fd) throw new AppError(400, 'Send the payment as a form', 'bad_request')
  const text = (k: string) => { const v = fd.get(k); return typeof v === 'string' && v.trim() !== '' ? v.trim() : null }
  const num = (k: string) => { const v = text(k); return v && /^\d+$/.test(v) ? Number(v) : null }
  const read = (k: string) => Promise.all(fd.getAll(k).filter((f): f is File => f instanceof File && f.size > 0).map(async (f) => ({ fileName: f.name, bytes: Buffer.from(await f.arrayBuffer()) })))
  const [proofs, slips] = [await read('proof'), await read('slip')]
  const registrationId = text('registrationId') ?? ''
  const r = await withTenant(actor, (tx) => recordPaymentWithProof(tx, actor, {
    registrationId, amount: num('amount') ?? 0, modeId: text('modeId') ?? '', txnRef: text('txnRef'), paidOn: text('paidOn'), remark: text('remark'), paperSlip: text('paperSlip') === '1',
    nextInstallmentDate: text('nextDate'), nextInstallmentAmount: num('nextAmount'),
  }, proofs, slips))
  revalidatePath('/', 'layout')
  // the first (token) fee gives the student a portal login, e-mailed to them
  const login = await loginAfterFirstPayment(actor, registrationId)
  return { receiptNo: r.receipt.receiptNo, amount: r.payment.amount, balanceAfter: r.balanceAfter, paperSlip: !!r.payment.manualSlipNo, login }
})
