export const dynamic = 'force-dynamic'
import { Screen } from '@/components/screen'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { myHome } from '@/modules/home/service'
import { systemAlerts } from '@/modules/ops/status'
import { dashboard } from '@/modules/reports/service'

export default async function Page() {
  const b = await requirePage('Dashboard')
  const { actor, ok } = b
  const d = await withTenant(actor, async (tx) => ({
    home: await myHome(tx, actor),
    dash: ok('read', 'report') ? await dashboard(tx, actor, actor.branchId) : null,
    alerts: await systemAlerts(tx, actor),
  }))
  return <Screen name="dashboard"
    home={{ sections: d.home, roleLabel: b.user.roleLabel }}
    dashboard={{ data: d.dash, firstName: b.user.name.split(' ')[0], scopeLabel: actor.branchId || !b.isSuper ? b.user.branchName : 'All branches', canAddEnquiry: ok('create', 'enquiry'), alerts: d.alerts }} />
}
