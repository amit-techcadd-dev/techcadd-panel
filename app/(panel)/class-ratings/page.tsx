export const dynamic = 'force-dynamic'
import { ClassRatingsPanel } from '@/components/class-ratings-panel'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { listClassRatings } from '@/modules/academics/class-ratings'

// Class ratings: the stars (and remarks) students give each day's class from their portal. Only "See class ratings"
// (the branch manager and head office by default). ?days=1|7|30|90 &low=1 (under 4 stars only)
export default async function Page({ searchParams }: { searchParams: Promise<{ days?: string; low?: string }> }) {
  const { actor, isSuper } = await requirePage('Class Ratings')
  const sp = await searchParams
  const d = await withTenant(actor, (tx) => listClassRatings(tx, actor, { days: Number(sp.days ?? 7), low: sp.low === '1' }))
  return <ClassRatingsPanel {...d} low={sp.low === '1'} showBranch={isSuper && !actor.branchId} />
}
