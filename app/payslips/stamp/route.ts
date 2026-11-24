import { getActor } from '@/lib/auth/current'
import { withTenant } from '@/lib/db/withTenant'
import { payslipStamp } from '@/modules/hr/payroll'

export const dynamic = 'force-dynamic'

// The branch's own payslip stamp, for its preview on Payroll → Payslip design ("See payroll").
export async function GET(req: Request) {
  const branch = new URL(req.url).searchParams.get('branch') ?? ''
  const { actor } = await getActor()
  const st = await withTenant(actor, (tx) => payslipStamp(tx, actor, branch)).catch(() => null)
  if (!st) return new Response('Not found', { status: 404 })
  return new Response(new Uint8Array(st.bytes), { headers: { 'Content-Type': st.mime, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } })
}
