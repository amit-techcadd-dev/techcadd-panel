import { appOrigin } from '@/lib/app-url'
import { getActor } from '@/lib/auth/current'
import { can } from '@/lib/auth/permissions'
import { withTenant } from '@/lib/db/withTenant'
import { receiptPdf } from '@/lib/pdf'
import { getReceipt } from '@/modules/fees/service'

export const dynamic = 'force-dynamic'

// Downloading needs Receipts → Print / download (seeing the receipt page needs only See); branch/student scope by RLS.
export async function GET(_req: Request, { params }: { params: Promise<{ receiptNo: string }> }) {
  const { receiptNo } = await params
  const { actor } = await getActor()
  if (!can(actor, 'print', 'receipt')) return new Response('Downloading receipts needs “Print / download” (Receipts)', { status: 403 })
  const r = await withTenant(actor, (tx) => getReceipt(tx, actor, decodeURIComponent(receiptNo))).catch(() => null)
  if (!r) return new Response('Not found', { status: 404 })
  // a paper slip has no generated receipt: its own file is what is downloaded
  if (r.paperSlip) return r.slips[0] ? Response.redirect(new URL(`/receipts/${encodeURIComponent(r.receiptNo)}/slip/${r.slips[0].id}?download`, await appOrigin()), 302) : new Response('Not found', { status: 404 })
  const pdf = await receiptPdf(r, `${await appOrigin()}/verify/receipt/${r.token}`)
  return new Response(new Uint8Array(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${r.receiptNo}.pdf"`,
      'Cache-Control': 'private, no-store',
    },
  })
}
