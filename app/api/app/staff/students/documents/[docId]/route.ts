import { withTenant } from '@/lib/db/withTenant'
import { getDocument } from '@/modules/documents/service'
import { AppError, fileResponse } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → open a student's document, as the panel's /documents/<id> gives it (getDocument: each kind with its own
// tick, the branch's own files by RLS). From Students or Registrations.
export const GET = staffRoute<{ docId: string }>(null, async ({ ctx, params }) => {
  if (!ctx.modules.includes('Registration') && !ctx.modules.includes('Students') && !ctx.modules.includes('Fees')) throw new AppError(403, 'Your role does not open this page.', 'forbidden')
  const d = await withTenant(ctx.actor, (tx) => getDocument(tx, ctx.actor, params.docId)).catch(() => null)
  if (!d) throw new AppError(404, 'Document not found', 'not_found')
  return fileResponse({ data: d.data, mime: d.mime, fileName: d.fileName })
})
