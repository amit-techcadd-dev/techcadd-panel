export const dynamic = 'force-dynamic'
import { Screen } from '@/components/screen'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { myHome } from '@/modules/home/service'
import { myHr } from '@/modules/hr/my'
import { systemAlerts } from '@/modules/ops/status'
import { dashboard, dashRange } from '@/modules/reports/service'
import { branchBoard } from '@/modules/reports/branch-board'

// ?from=YYYY-MM-DD&to=YYYY-MM-DD: the period of the numbers (none: this month so far)
const monthSoFar = () => { const t = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10); return { from: t.slice(0, 8) + '01', to: t } }

export default async function Page({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const b = await requirePage('Dashboard')
  const sp = await searchParams
  const range = dashRange(sp.from, sp.to)
  const { actor, ok } = b
  const d = await withTenant(actor, async (tx) => ({
    home: await myHome(tx, actor),
    dash: ok('read', 'report') ? await dashboard(tx, actor, actor.branchId, range) : null,
    // head office, all branches: a card per branch and the bars comparing them (the same period as the numbers)
    branches: ok('read', 'report') && b.isSuper && !actor.branchId ? await branchBoard(tx, actor, range ?? monthSoFar()) : null,
    alerts: await systemAlerts(tx, actor),
    // the person's own leaves, late days and absent days (only with an HR profile)
    mine: await myHr(tx, actor).catch(() => null),
  }))
  return <Screen name="dashboard"
    home={{ sections: d.home, roleLabel: b.user.roleLabel }}
    dashboard={{ data: d.dash, firstName: b.user.name.split(' ')[0], scopeLabel: actor.branchId || !b.isSuper ? b.user.branchName : 'All branches', canAddEnquiry: ok('create', 'enquiry'), alerts: d.alerts, mine: d.mine, branches: d.branches }} />
}
