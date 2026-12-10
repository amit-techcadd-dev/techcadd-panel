import { bulkMarkPrintedAction, markAllPrintedAction } from '@/app/bulk-actions'
import { AppError, body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Print Certificates → mark printed WITHOUT downloading (printed some other way), the panel's own bulk
// actions (printing:complete): { ids: [certificateId, ...] } (bulkMarkPrintedAction: each kind it still needs), or
// { all: true, q } (markAllPrintedAction: every certificate waiting that matches the search). Returns { done, skipped }.
export const POST = staffRoute('Print Certificates', async ({ req }) => {
  const b = await body(req)
  if (b.all === true) return unwrap(await markAllPrintedAction(typeof b.q === 'string' ? b.q : '')) ?? null
  const ids = Array.isArray(b.ids) ? b.ids.filter((x): x is string => typeof x === 'string') : []
  if (!ids.length) throw new AppError(400, 'Pick the certificates to mark printed', 'bad_request')
  return unwrap(await bulkMarkPrintedAction(ids)) ?? null
})
