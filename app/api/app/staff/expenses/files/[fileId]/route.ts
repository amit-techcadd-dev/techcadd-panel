import { withTenant } from '@/lib/db/withTenant'
import { getExpenseFile } from '@/modules/expenses/service'
import { AppError, fileResponse } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → an expense's proof, as the panel's /expense-files/<id> gives it: RLS decides visibility, so another
// branch's file, or one without Expenses → See, is "not found".
export const GET = staffRoute<{ fileId: string }>('Expenses', async ({ ctx: { actor }, params }) => {
  const f = await withTenant(actor, (tx) => getExpenseFile(tx, actor, params.fileId)).catch(() => null)
  if (!f) throw new AppError(404, 'File not found', 'not_found')
  return fileResponse({ data: f.data, mime: f.mime, fileName: f.fileName })
})
