export const dynamic = 'force-dynamic'
import { Screen } from '@/components/screen'
import { mayGrant } from '@/lib/auth/permissions'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { listUsers } from '@/modules/users/service'
import { listEmployees } from '@/modules/hr/employees'
import { todayIST } from '@/lib/ist'

export default async function Page({ searchParams }: { searchParams: Promise<{ add?: string; card?: string }> }) {
  const b = await requirePage('Users & Staff')
  const sp = await searchParams
  const { actor, ok, isSuper } = b
  const hrCan = { create: ok('create', 'staff'), update: ok('update', 'staff'), leave: ok('leave', 'staff'), active: ok('delete', 'staff'), readers: ok('assign', 'staff'), pii: ok('pii', 'staff'), approve: ok('approve', 'staff'), pay: ok('update', 'payroll'), paySee: ok('read', 'payroll') }
  const seesHr = ok('read', 'staff')
  const [staff, hr] = await withTenant(actor, async (tx) => [await listUsers(tx, actor), seesHr ? await listEmployees(tx, actor) : []] as const)
  return <Screen name="users" props={{
    rows: staff, hr, hrCan, today: todayIST(), branches: b.branches, isSuper, canCreate: ok('create', 'user') || ok('create', 'staff') || ok('create', 'b2b'), canStaffLogins: ok('create', 'user'), canPartner: ok('create', 'b2b'), canHr: ok('create', 'staff'), canHrRoles: ok('create', 'staff') && ok('roles', 'staff'), canLeave: ok('leave', 'staff'), canPay: ok('update', 'payroll'),
    openAdd: sp.add === '1', presetCard: (sp.card ?? '').toUpperCase().replace(/[^A-F0-9]/g, '').slice(0, 32), canEdit: ok('update', 'user') || ok('roles', 'user') || ok('password', 'user') || ok('status', 'user') || ok('delete', 'user'),
    can: { roles: ok('roles', 'user'), password: ok('password', 'user'), status: ok('status', 'user'), delete: ok('delete', 'user') }, canBranches: ok('staff', 'branch'), currentUserId: actor.userId, canProfile: ok('staff', 'report'), actingBranchId: actor.branchId,
    roles: b.roleRows.map((r) => ({ key: r.key, name: r.name, kind: r.kind, description: r.description, noBranch: r.noBranch, online: r.kind !== 'super' && (r.permissions ?? []).includes('batch:online'), grantable: mayGrant({ isSuper, perms: actor.perms ?? [] }, r) })),
  }} />
}
