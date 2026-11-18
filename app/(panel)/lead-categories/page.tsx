export const dynamic = 'force-dynamic'
import { Screen } from '@/components/screen'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { leadCategoryCounts } from '@/modules/catalog/service'
import { listCampaigns } from '@/modules/notifications/broadcasts'

// Lead categories: head office keeps the list; everyone sees how many calls, leads and visited enquiries are in each.
export default async function Page() {
  const b = await requirePage('Lead Categories')
  const canEdit = b.isSuper && b.ok('update', 'catalog')
  const d = await withTenant(b.actor, async (tx) => ({ categories: await leadCategoryCounts(tx), campaigns: canEdit ? await listCampaigns(tx, { activeOnly: true }) : [] }))
  // the campaigns a category can send: for leads, and every {{n}} filled by the panel itself (name, branch, course)
  const campaigns = d.campaigns.filter((w) => w.audience !== 'students' && w.params.every((x) => x.field !== 'text' && x.field !== 'reg_no' && x.field !== 'balance'))
    .map((w) => ({ id: w.id, label: w.label, campaign: w.campaign }))
  return <Screen name="leadCategories" props={{ categories: d.categories, campaigns, canEdit }} />
}
