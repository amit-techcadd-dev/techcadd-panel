import { withTenant } from '@/lib/db/withTenant'
import { listGroups } from '@/modules/hr/groups'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Teams (as app/(panel)/hr/teams), read only: "All members" and the branch's groups with their lead and
// members. Groups are made branch by branch: head office with no branch picked gets needBranch.
export const GET = staffRoute('Teams', async ({ ctx: { actor, ok } }) => {
  if (!actor.branchId) return { needBranch: true, groups: [], canEdit: false }
  const groups = await withTenant(actor, (tx) => listGroups(tx, actor))
  return plain({ needBranch: false, groups, canEdit: ok('members', 'staff') })
})
