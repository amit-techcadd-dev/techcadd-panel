export const dynamic = 'force-dynamic'
import { Screen } from '@/components/screen'
import { mayGrant } from '@/lib/auth/permissions'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { listUsers } from '@/modules/users/service'

export default async function Page({ searchParams }: { searchParams: Promise<{ add?: string; card?: string }> }) {
  const b = await requirePage('Users & Staff')
  const sp = await searchParams
  const { actor, ok, isSuper } = b
  const staff = await withTenant(actor, (tx) => listUsers(tx, actor))
  return <Screen name="users" props={{
    rows: staff, branches: b.branches, isSuper, canCreate: ok('create', 'user') || ok('create', 'staff'), canStaffLogins: ok('create', 'user'), canHr: ok('create', 'staff'), canLeave: ok('leave', 'staff'),
    openAdd: sp.add === '1', presetCard: (sp.card ?? '').toUpperCase().replace(/[^A-F0-9]/g, '').slice(0, 32), canEdit: ok('update', 'user') || ok('roles', 'user') || ok('password', 'user') || ok('status', 'user') || ok('delete', 'user'),
    can: { roles: ok('roles', 'user'), password: ok('password', 'user'), status: ok('status', 'user'), delete: ok('delete', 'user') }, canBranches: ok('staff', 'branch'), currentUserId: actor.userId, actingBranchId: actor.branchId,
    roles: b.roleRows.map((r) => ({ key: r.key, name: r.name, kind: r.kind, description: r.description, noBranch: r.noBranch, grantable: mayGrant({ isSuper, perms: actor.perms ?? [] }, r) })),
  }} />
}
