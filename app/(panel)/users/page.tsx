export const dynamic = 'force-dynamic'
import { Screen } from '@/components/screen'
import { mayGrant } from '@/lib/auth/permissions'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { listUsers } from '@/modules/users/service'

export default async function Page() {
  const b = await requirePage('Users & Staff')
  const { actor, ok, isSuper } = b
  const staff = await withTenant(actor, (tx) => listUsers(tx, actor))
  return <Screen name="users" props={{
    rows: staff, branches: b.branches, isSuper, canCreate: ok('create', 'user') || ok('create', 'b2b'), canStaffLogins: ok('create', 'user'), canPartner: ok('create', 'b2b'), canEdit: ok('update', 'user') || ok('roles', 'user') || ok('password', 'user') || ok('status', 'user') || ok('delete', 'user'),
    can: { roles: ok('roles', 'user'), password: ok('password', 'user'), status: ok('status', 'user'), delete: ok('delete', 'user') }, canBranches: ok('staff', 'branch'), currentUserId: actor.userId, canProfile: ok('staff', 'report'), actingBranchId: actor.branchId,
    roles: b.roleRows.map((r) => ({ key: r.key, name: r.name, kind: r.kind, description: r.description, noBranch: r.noBranch, grantable: mayGrant({ isSuper, perms: actor.perms ?? [] }, r) })),
  }} />
}
