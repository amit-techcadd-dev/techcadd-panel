import { getActor } from '@/lib/auth/current'
import { withTenant } from '@/lib/db/withTenant'
import { payslipPdf } from '@/lib/payslip-pdf'
import { getPayslip } from '@/modules/hr/payroll'

export const dynamic = 'force-dynamic'

// A payslip as a PDF: one's own once the month is locked (no tick), or anyone's of the branch with "See payroll".
// ?download saves it; without, it opens in the browser.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { actor } = await getActor()
  const s = await withTenant(actor, (tx) => getPayslip(tx, actor, id)).catch(() => null)
  if (!s) return new Response('Not found', { status: 404 })
  const pdf = await payslipPdf(s)
  const name = `payslip_${s.empCode}_${s.month}.pdf`.replace(/[^\w.-]/g, '_')
  return new Response(new Uint8Array(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `${new URL(req.url).searchParams.has('download') ? 'attachment' : 'inline'}; filename="${name}"`,
      'Cache-Control': 'private, no-store',
    },
  })
}
