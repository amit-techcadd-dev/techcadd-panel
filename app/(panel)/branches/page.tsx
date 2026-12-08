export const dynamic = 'force-dynamic'
import { Screen } from '@/components/screen'
import { mayGrant } from '@/lib/auth/permissions'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { branchWebsites } from '@/lib/db/schema'

export default async function Page() {
  const b = await requirePage('Branches')
  const { actor, isSuper } = b
  const roles = b.roleRows.map((r) => ({ key: r.key, name: r.name, kind: r.kind, description: r.description, noBranch: r.noBranch, online: r.kind !== 'super' && (r.permissions ?? []).includes('batch:online'), grantable: mayGrant({ isSuper, perms: actor.perms ?? [] }, r) }))
  // every website of each branch (the main one first)
  const sites = await withTenant(actor, (tx) => tx.select({ branchId: branchWebsites.branchId, url: branchWebsites.url }).from(branchWebsites).orderBy(branchWebsites.sort, branchWebsites.createdAt))
  const branches = b.branches.map((x) => ({ ...x, websites: sites.filter((w) => w.branchId === x.id).map((w) => w.url) }))
  return <Screen name="branches" props={{ branches, roles, canAdd: b.ok('create', 'branch'), canDelete: b.ok('delete', 'branch') && isSuper }} />
}
