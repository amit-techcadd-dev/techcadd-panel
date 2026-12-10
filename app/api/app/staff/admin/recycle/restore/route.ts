import { restoreItemAction } from '@/app/actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'
import { KINDS, type Kind } from '@/modules/ops/recycle'

export const dynamic = 'force-dynamic'

// Staff app → Recycle Bin → restore: { kind, id } (restoreItemAction: the bin's "Restore" tick; a staff login also
// needs "Edit users").
export const POST = staffRoute('Recycle Bin', async ({ req }) => {
  const b = await body(req)
  const k = typeof b.kind === 'string' ? b.kind : ''
  const kind = (k === 'archive' || Object.hasOwn(KINDS, k) ? k : 'archive') as Kind | 'archive'
  return unwrap(await restoreItemAction(kind, typeof b.id === 'string' ? b.id : '')) ?? null
})
