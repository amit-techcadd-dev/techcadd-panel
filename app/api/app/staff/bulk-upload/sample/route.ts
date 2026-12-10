import { withTenant } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'
import { KINDS, type Kind } from '@/lib/import/bulk-spec'
import { sampleCsv, sampleXlsx } from '@/lib/import/workbook'
import { sampleBook } from '@/modules/import/bulk'
import { AppError, fileResponse } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Staff app → Bulk Upload → the sample sheet to fill: ?kind=calls&cols=a,b,fu_status&fu=3&format=xlsx|csv (&branch=<id>
// for head office: that branch's staff and lists go in the drop-downs). The same workbook as the panel's
// /api/bulk/sample (sampleBook: only for kinds this person may upload), sent as a file to open or share.
export const GET = staffRoute('Bulk Upload', async ({ ctx: { actor: me, isSuper }, url }) => {
  const sp = url.searchParams
  const kind = (sp.get('kind') ?? '') as Kind
  if (!Object.hasOwn(KINDS, kind)) throw new AppError(400, 'Choose what to upload')
  const branch = sp.get('branch') ?? ''
  const actor = isSuper && UUID.test(branch) ? { ...me, branchId: branch } : me
  const book = await withTenant(actor, (tx) => sampleBook(tx, actor, kind, (sp.get('cols') ?? '').split(',').filter(Boolean), Number(sp.get('fu') ?? 0)))
  const csv = sp.get('format') === 'csv'
  const fileName = `${KINDS[kind].label.replace(/[^A-Za-z]+/g, '-').replace(/-+$/, '')}-sample-${todayIST()}.${csv ? 'csv' : 'xlsx'}`
  return fileResponse({
    data: csv ? sampleCsv(book) : sampleXlsx(book), fileName,
    mime: csv ? 'text/csv; charset=utf-8' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
})
