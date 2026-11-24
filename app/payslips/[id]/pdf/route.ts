import { getActor } from '@/lib/auth/current'
import { withSystem, withTenant } from '@/lib/db/withTenant'
import { payslipPdf } from '@/lib/payslip-pdf'
import { getPayslip, payslipArt } from '@/modules/hr/payroll'

export const dynamic = 'force-dynamic'

// A payslip as a PDF: one's own once the month is locked (no tick), or anyone's of the branch with "See payroll".
// ?download saves it; without, it opens in the browser.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { actor } = await getActor()
  const s = await withTenant(actor, (tx) => getPayslip(tx, actor, id)).catch(() => null)
  if (!s) return new Response('Not found', { status: 404 })
  // the letterhead and stamp it prints on: read on the server's own connection, once the slip itself was allowed
  const art = await withSystem((sys) => payslipArt(sys, s.branchId))
  const pdf = await payslipPdf(s, art)
  const name = `salary-slip_${s.empCode}_${s.month}.pdf`.replace(/[^\w.-]/g, '_')
  return new Response(new Uint8Array(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `${new URL(req.url).searchParams.has('download') ? 'attachment' : 'inline'}; filename="${name}"`,
      'Cache-Control': 'private, no-store',
    },
  })
}
