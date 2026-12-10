import { withTenant } from '@/lib/db/withTenant'
import { leadCategoryCounts } from '@/modules/catalog/service'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Lead Categories (app/(panel)/lead-categories, read-only): every category and how many random calls,
// leads and visited enquiries are in it, by the page's own service. Keeping the list is head office's, in the panel.
export const GET = staffRoute('Lead Categories', async ({ ctx }) => {
  const categories = await withTenant(ctx.actor, (tx) => leadCategoryCounts(tx))
  return plain({ categories })
})
