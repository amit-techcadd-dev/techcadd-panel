export const dynamic = 'force-dynamic'
import { Screen } from '@/components/screen'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { listRules } from '@/modules/settings/service'

export default async function Page() {
  const b = await requirePage('Settings')
  const rules = await withTenant(b.actor, (tx) => listRules(tx))
  return <Screen name="settings" props={{ rules, canEdit: b.ok('update', 'setting') }} />
}
