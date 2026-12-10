import { leadPoolAction } from '@/app/actions'
import type { PoolInput } from '@/modules/leads/service'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'
import { inBranch } from '../../shared'

export const dynamic = 'force-dynamic'

// Staff app: how many leads match the filters before sharing them out ({ available, byBranch, byCategory }), by the
// panel's own action (leadPoolAction).
export const POST = staffRoute('Lead Distribution', async ({ req, ctx }) => {
  const b = await body(req)
  return unwrap(await leadPoolAction(inBranch(ctx, b) as PoolInput))
})
