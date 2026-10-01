export const dynamic = 'force-dynamic'
import { Screen } from '@/components/screen'
import { mayGrant } from '@/lib/auth/permissions'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { listRules } from '@/modules/settings/service'

export default async function Page() {
  const b = await requirePage('Settings')
  const { actor, isSuper } = b
  const rules = await withTenant(actor, (tx) => listRules(tx))
  const roles = b.roleRows.map((r) => ({ key: r.key, name: r.name, kind: r.kind, description: r.description, grantable: mayGrant({ isSuper, perms: actor.perms ?? [] }, r) }))
  return <Screen name="settings" settings={{ rules, canEdit: b.ok('update', 'setting') }} branches={isSuper ? { branches: b.branches, roles } : null} />
}
