export const dynamic = 'force-dynamic'
import { HrGroupsPanel } from '@/components/hr-groups'
import { withTenant } from '@/lib/db/withTenant'
import { requirePage } from '@/lib/panel/base'
import { listGroups } from '@/modules/hr/groups'

// Teams: "All members" and the branch's groups (lead, members). Changing them needs "Team groups".
export default async function Page() {
  const { actor, ok } = await requirePage('Teams')
  if (!actor.branchId) {
    return <section className="page-container col-page"><div className="page-heading"><div><p className="eyebrow">HR / Teams</p><h1>Teams</h1><p className="subheading">Groups are made branch by branch: pick a branch in the sidebar first.</p></div></div></section>
  }
  const groups = await withTenant(actor, (tx) => listGroups(tx, actor))
  return <HrGroupsPanel groups={groups} canEdit={ok('members', 'staff')} />
}
