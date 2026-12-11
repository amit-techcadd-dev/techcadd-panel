import { withTenant } from '@/lib/db/withTenant'
import { printQueue } from '@/modules/certificates/printing'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

const SIZE = 25

// Staff app → Print Certificates (as app/(panel)/print-certificates): the printing queue, every certificate asked to print
// until it is downloaded to print, with who printed each kind (course, project) and when. Same service, same branch
// rules. ?status=waiting (default) | printed | all, ?q= (name, phone, registration or certificate no.), ?page= (0 = first).
export const GET = staffRoute('Print Certificates', async ({ ctx: { actor, ok, isSuper }, url }) => {
  const sp = url.searchParams
  const s = sp.get('status')
  const status = s === 'printed' || s === 'all' ? s : 'waiting'
  const q = (sp.get('q') ?? '').trim().slice(0, 80)
  const page = Math.max(0, Math.min(100000, Math.floor(Number(sp.get('page')) || 0)))
  const d = await withTenant(actor, (tx) => printQueue(tx, actor, { status: status === 'all' ? '' : status, q, branchId: actor.branchId, limit: SIZE, offset: page * SIZE }))
  return plain({
    ...d, status, q, page, size: SIZE, showBranch: isSuper && !actor.branchId,
    // print: download (marks printed); mark: mark printed without downloading
    can: { print: ok('update', 'printing'), mark: ok('complete', 'printing') },
  })
})
