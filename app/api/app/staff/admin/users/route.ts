import { withTenant } from '@/lib/db/withTenant'
import { listRoles } from '@/modules/roles/service'
import { listUsers } from '@/modules/users/service'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Users & Staff (as app/(panel)/users): everyone's login with their roles, branch, active or not and last
// sign-in; what this person may do to a login (switch it off or on, a new password). Roles are changed in the panel.
export const GET = staffRoute('Users & Staff', async ({ ctx: { actor, ok, isSuper } }) => {
  const d = await withTenant(actor, async (tx) => ({ rows: await listUsers(tx, actor), roles: await listRoles(tx) }))
  const names = Object.fromEntries(d.roles.map((r) => [r.key, r.name]))
  return plain({
    rows: d.rows.map((u) => ({
      id: u.id, name: u.name, email: u.email, phone: u.phone, roles: u.roles.map((r) => names[r] ?? r), isActive: u.isActive,
      branchName: u.branchName, alsoBranches: u.alsoBranches.map((b) => b.name), createdAt: u.createdAt, lastLoginAt: u.lastLoginAt, branchMade: u.branchMade,
    })),
    me: actor.userId, isSuper,
    can: { status: ok('status', 'user'), password: ok('password', 'user') },
  })
})
