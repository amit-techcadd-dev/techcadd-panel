export const dynamic = 'force-dynamic'
import { MasterClassesPanel } from '@/components/master-classes-panel'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { listMasterClasses, masterClassOptions } from '@/modules/masterclasses/service'

// Master classes: special classes for the students a filter picks (branches, courses, trainers). Students book a seat
// from their portal; the invitation goes on WhatsApp.
export default async function Page() {
  const b = await requirePage('Master Classes')
  const { rows, options } = await withTenant(b.actor, async (tx) => ({ rows: await listMasterClasses(tx, b.actor), options: await masterClassOptions(tx, b.actor) }))
  return <MasterClassesPanel rows={rows} options={options} isSuper={b.isSuper}
    branches={b.branches.map((x) => ({ id: x.id, code: x.code, name: x.name }))}
    can={{ create: b.ok('create', 'masterclass'), update: b.ok('update', 'masterclass'), remove: b.ok('delete', 'masterclass'), whatsapp: b.ok('whatsapp', 'masterclass') }} />
}
