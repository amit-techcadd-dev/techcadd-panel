import { withTenant } from '@/lib/db/withTenant'
import { listRoles } from '@/modules/roles/service'
import { listBranches } from '@/modules/branches/service'
import { MODULES } from '@/lib/panel/modules'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app: who is signed in, their roles, the branch they work in (and the ones they may switch to), and the panel
// pages their roles open (the app shows only those).
export const GET = staffRoute(null, async ({ ctx }) => {
  const { session: s, actor, modules, isSuper } = ctx
  const [roles, all] = await withTenant(actor, async (tx) => [await listRoles(tx), isSuper ? await listBranches(tx) : []] as const)
  const branches = isSuper ? all.map((b) => ({ id: b.id, code: b.code, name: b.name })) : ctx.branches
  return {
    user: { id: s.userId, name: s.name, email: s.email },
    role: actor.role,
    roleLabel: (actor.roles ?? [actor.role]).map((k) => roles.find((r) => r.key === k)?.name ?? k).join(' · '),
    branchId: actor.branchId,
    branchName: branches.find((b) => b.id === actor.branchId)?.name ?? (isSuper ? 'All branches' : null),
    branches, isSuper, modules,
    // what the app's quick actions may offer (the pages open to people who only read them)
    can: { register: ctx.ok('create', 'registration'), enquiry: ctx.ok('create', 'enquiry'), call: ctx.ok('create', 'call') },
    // every page they may open, with its panel path and menu group (the app opens the ones it has no screen for in the panel)
    pages: MODULES.filter((m) => modules.includes(m.key)).map((m) => ({ key: m.key, path: m.path, group: m.group })),
  }
})
