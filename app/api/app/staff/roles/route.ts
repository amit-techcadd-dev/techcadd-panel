import { saveRoleAction } from '@/app/actions'
import { ACTIONS, CATALOG, PERM_GROUPS, PERM_HELP, type Resource } from '@/lib/auth/permissions'
import { withTenant } from '@/lib/db/withTenant'
import { cachedCatalogs } from '@/modules/catalog/service'
import { listRoles } from '@/modules/roles/service'
import { body, unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

const actionsOf = (res: Resource) => ACTIONS.filter((a) => CATALOG[res].actions[a])
// the permission sheet as the panel groups it: area by area, each tick with what it allows
const GROUPS = PERM_GROUPS.map((g) => ({
  title: g.title, hint: g.hint,
  areas: g.areas.map((res) => ({
    key: res, label: CATALOG[res].label, about: PERM_HELP[res].about, hasRead: !!CATALOG[res].actions.read,
    actions: actionsOf(res).map((a) => ({ key: a, label: CATALOG[res].actions[a] ?? a, help: PERM_HELP[res].actions[a] ?? '' })),
  })),
}))
const TOTAL = GROUPS.reduce((n, g) => n + g.areas.reduce((m, a) => m + a.actions.length, 0), 0)

// Staff app → Roles & Permissions (as app/(panel)/roles): every role with its users, kind (super / staff / student /
// partner), whether it is locked or built in, works without a branch, its ticks and which lead sources it sees; the
// permission sheet grouped as the panel groups it (with each tick's help); the lead sources; and whether this person
// may change roles (role:update, head office).
export const GET = staffRoute('Roles & Permissions', async ({ ctx: { actor, ok } }) => {
  const d = await withTenant(actor, async (tx) => ({ roles: await listRoles(tx), sources: (await cachedCatalogs(tx)).sources }))
  return plain({ roles: d.roles, groups: GROUPS, total: TOTAL, sources: d.sources.map((x) => ({ id: x.id, value: x.value })), canEdit: ok('update', 'role') })
})

// Staff app → Roles & Permissions → save a role (saveRoleAction, as the panel's "Save changes" and New / Edit role):
// { key (absent = a new role), name, description, noBranch, permissions: ['area:action', ...] }. "See" comes with any
// other tick of an area (the service adds it). A new role starts with seeing courses only. Returns the role's key.
export const POST = staffRoute('Roles & Permissions', async ({ req }) => {
  const b = await body(req)
  const permissions = Array.isArray(b.permissions) ? b.permissions.filter((x): x is string => typeof x === 'string') : ['catalog:read']
  return unwrap(await saveRoleAction({
    key: typeof b.key === 'string' && b.key ? b.key : null, name: typeof b.name === 'string' ? b.name : '',
    description: typeof b.description === 'string' ? b.description : '', permissions,
    ...(typeof b.noBranch === 'boolean' ? { noBranch: b.noBranch } : {}),
  }))
})
