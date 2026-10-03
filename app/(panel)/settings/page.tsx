export const dynamic = 'force-dynamic'
import { Screen } from '@/components/screen'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { listLeadCategories } from '@/modules/catalog/service'
import { listRules } from '@/modules/settings/service'

export default async function Page() {
  const b = await requirePage('Settings')
  const d = await withTenant(b.actor, async (tx) => ({ rules: await listRules(tx), categories: await listLeadCategories(tx) }))
  return <Screen name="settings" props={{ rules: d.rules, canEdit: b.ok('update', 'setting'), categories: d.categories, canEditCategories: b.isSuper && b.ok('update', 'catalog') }} />
}
