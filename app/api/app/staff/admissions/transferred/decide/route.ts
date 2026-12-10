import { decideLeadReturnAction } from '@/app/actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app: the RM team answers a "give it back" request: { requestId, approve, note? } (a refusal needs a note).
// The panel's own action checks the assign tick.
export const POST = staffRoute('Transferred Leads', async ({ req }) => {
  const b = await body(req)
  const note = typeof b.note === 'string' && b.note.trim() ? b.note.trim() : null
  return unwrap(await decideLeadReturnAction({ requestId: String(b.requestId ?? ''), approve: b.approve === true, note }))
})
