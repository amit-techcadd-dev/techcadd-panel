export const dynamic = 'force-dynamic'
import { Screen } from '@/components/screen'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { cachedCatalogs } from '@/modules/catalog/service'

export default async function Page() {
  const b = await requirePage('Roles & Permissions')
  // the lead sources, for "Which leads" under Leads & enquiries
  const sources = (await withTenant(b.actor, (tx) => cachedCatalogs(tx))).sources
  return <Screen name="roles" props={{ roles: b.roleRows, canEdit: b.ok('update', 'role'), sources }} />
}
