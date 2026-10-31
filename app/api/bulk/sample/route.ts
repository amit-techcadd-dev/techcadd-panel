import { getActor } from '@/lib/auth/current'
import { withTenant } from '@/lib/db/withTenant'
import { KINDS, type Kind } from '@/lib/import/bulk-spec'
import { sampleCsv, sampleXlsx } from '@/lib/import/workbook'
import { sampleBook } from '@/modules/import/bulk'
import { todayIST } from '@/lib/ist'

export const dynamic = 'force-dynamic'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// The sample sheet for Bulk Upload: ?kind=calls&cols=a,b,fu_status&fu=3&format=xlsx|csv (&branch=<id> for head office:
// the staff list of that branch).
export async function GET(req: Request) {
  const url = new URL(req.url)
  const kind = url.searchParams.get('kind') as Kind
  if (!Object.hasOwn(KINDS, kind)) return new Response('Unknown kind', { status: 400 })
  const { actor: me } = await getActor()
  const branch = url.searchParams.get('branch') ?? ''
  const actor = me.role === 'super_admin' && UUID.test(branch) ? { ...me, branchId: branch } : me
  try {
    const book = await withTenant(actor, (tx) => sampleBook(tx, actor, kind, (url.searchParams.get('cols') ?? '').split(',').filter(Boolean), Number(url.searchParams.get('fu') ?? 0)))
    const csv = url.searchParams.get('format') === 'csv'
    const name = `${KINDS[kind].label.replace(/[^A-Za-z]+/g, '-').replace(/-+$/, '')}-sample-${todayIST()}.${csv ? 'csv' : 'xlsx'}`
    return new Response(new Uint8Array(csv ? sampleCsv(book) : sampleXlsx(book)), {
      headers: {
        'Content-Type': csv ? 'text/csv; charset=utf-8' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'private, no-store',
      },
    })
  } catch (e) {
    return new Response(e instanceof Error && e.message.startsWith('Forbidden') ? 'Not allowed' : 'Could not make the sample', { status: 403 })
  }
}
