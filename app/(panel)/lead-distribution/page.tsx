export const dynamic = 'force-dynamic'
import { Screen } from '@/components/screen'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { listTelecallers } from '@/modules/leads/service'

export default async function Page() {
  const b = await requirePage('Lead Distribution')
  const telecallers = await withTenant(b.actor, (tx) => listTelecallers(tx, b.actor))
  return <Screen name="leads" props={{ telecallers, branches: b.branches, isSuper: b.isSuper }} />
}
