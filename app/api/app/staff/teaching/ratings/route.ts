import { withTenant } from '@/lib/db/withTenant'
import { listClassRatings } from '@/modules/academics/class-ratings'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Class Ratings (as app/(panel)/class-ratings): ?days=1|7|30|90, ?low=1 (under 4 stars only).
export const GET = staffRoute('Class Ratings', async ({ ctx: { actor, isSuper }, url }) => {
  const days = Number(url.searchParams.get('days') ?? 7)
  const low = url.searchParams.get('low') === '1'
  const d = await withTenant(actor, (tx) => listClassRatings(tx, actor, { days, low }))
  return plain({ ...d, days: [1, 7, 30, 90].includes(days) ? days : 7, low, showBranch: isSuper && !actor.branchId })
})
