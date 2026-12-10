import { setRegNumberingAction } from '@/app/actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Branches → Registration numbers (head office; setRegNumberingAction): { format, next }. Format parts
// {n} {nnnn} {yyyy} {yy} {code}; empty = the default; next empty = carry on. A number already used is never given again.
export const POST = staffRoute<{ id: string }>('Branches', async ({ req, params }) => {
  const b = await body(req)
  const format = typeof b.format === 'string' && b.format.trim() ? b.format.trim() : null
  const next = typeof b.next === 'number' ? b.next : typeof b.next === 'string' && b.next.trim() ? Number(b.next) : null
  return plain(unwrap(await setRegNumberingAction(params.id, format, next)))
})
