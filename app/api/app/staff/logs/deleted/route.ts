import { restoreDeletedAction } from '@/app/actions'
import { withTenant } from '@/lib/db/withTenant'
import { listDeleted } from '@/modules/enquiries/service'
import { AppError, body, unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Logs → Deleted leads & calls (the panel's second Logs tab): random calls and leads deleted in the last
// 30 days, with who deleted them and how many days they are still shown; what this person may restore.
export const GET = staffRoute('Logs', async ({ ctx: { actor, ok } }) => {
  const rows = await withTenant(actor, (tx) => listDeleted(tx, actor))
  return plain({ rows, canRestore: { call: ok('delete', 'call'), lead: ok('delete', 'enquiry') } })
})

// Staff app → Logs → restore a deleted lead or random call: { kind: 'call' | 'lead', id } (restoreDeletedAction, the
// panel's own Restore button: the same permission and branch checks).
export const POST = staffRoute('Logs', async ({ req }) => {
  const b = await body(req)
  if ((b.kind !== 'call' && b.kind !== 'lead') || typeof b.id !== 'string') throw new AppError(400, 'Say which record to restore', 'bad_request')
  return unwrap(await restoreDeletedAction(b.kind, b.id)) ?? null
})
