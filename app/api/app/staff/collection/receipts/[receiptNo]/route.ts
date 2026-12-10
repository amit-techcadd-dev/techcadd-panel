import { appOrigin } from '@/lib/app-url'
import { withTenant } from '@/lib/db/withTenant'
import { receiptPdf } from '@/lib/pdf'
import { getReceipt, paperSlipFile } from '@/modules/fees/service'
import { AppError, fileResponse } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → a receipt's PDF, as the panel's /receipts/<no>/pdf gives it: Receipts → Print / download, the branch's
// own receipts (RLS). A paper slip has no generated receipt: its uploaded file is what is sent.
export const GET = staffRoute<{ receiptNo: string }>(null, async ({ ctx: { actor, ok }, params }) => {
  if (!ok('print', 'receipt')) throw new AppError(403, 'Downloading receipts needs “Print / download” (Receipts)', 'forbidden')
  const receiptNo = decodeURIComponent(params.receiptNo)
  const out = await withTenant(actor, async (tx) => {
    const r = await getReceipt(tx, actor, receiptNo)
    return { r, slip: r.paperSlip && r.slips[0] ? await paperSlipFile(tx, actor, receiptNo, r.slips[0].id) : null }
  }).catch(() => null)
  if (!out || (out.r.paperSlip && !out.slip)) throw new AppError(404, 'Receipt not found', 'not_found')
  if (out.slip) return fileResponse({ data: out.slip.data, mime: out.slip.mime, fileName: out.slip.fileName })
  const pdf = await receiptPdf(out.r, `${await appOrigin()}/verify/receipt/${out.r.token}`)
  return fileResponse({ data: pdf, mime: 'application/pdf', fileName: `${out.r.receiptNo}.pdf` })
})
