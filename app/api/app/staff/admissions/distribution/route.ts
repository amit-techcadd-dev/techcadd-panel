import { distributeLeadsAction } from '@/app/actions'
import { withTenant } from '@/lib/db/withTenant'
import { cachedCatalogs } from '@/modules/catalog/service'
import { leadProgress, listTelecallers, type DistributeInput } from '@/modules/leads/service'
import { body, unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'
import { inBranch } from '../shared'

export const dynamic = 'force-dynamic'

// Staff app → Lead Distribution (app/(panel)/lead-distribution): the people who work leads, what each did with the
// leads given to them, and the lead categories and sources to pick from. The same services as the page.
export const GET = staffRoute('Lead Distribution', async ({ ctx }) => {
  const { actor } = ctx
  const d = await withTenant(actor, async (tx) => {
    const { leadCategories, sources } = await cachedCatalogs(tx)
    return { telecallers: await listTelecallers(tx, actor), progress: await leadProgress(tx, actor), categories: leadCategories, sources }
  })
  return plain({ ...d, isSuper: ctx.isSuper, branchId: actor.branchId })
})

// Share out: the panel's own action (distributeLeadsAction) with the filters, the people and how many each.
export const POST = staffRoute('Lead Distribution', async ({ req, ctx }) => {
  const b = await body(req)
  return unwrap(await distributeLeadsAction(inBranch(ctx, b) as DistributeInput))
})
