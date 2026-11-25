export const dynamic = 'force-dynamic'
import { TabletsTab } from '@/components/hr-employees'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { listDevices } from '@/modules/hr/face'

// HR → Tablet Requests (head office only): every branch's face tablets, the ones waiting first. Accepting one makes the
// tablet's own login (shown once); the same list is also under Cards & Readers → Face tablets.
export default async function Page() {
  const { actor, isSuper, branches } = await requirePage('Tablet Requests')
  const tablets = await withTenant(actor, (tx) => listDevices(tx, actor))
  return <TabletsTab tablets={tablets} isSuper={isSuper} branches={branches.map((b) => ({ id: b.id, name: b.name }))} />
}
