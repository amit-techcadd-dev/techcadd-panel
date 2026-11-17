export const dynamic = 'force-dynamic'
import { HrEmployeesPanel } from '@/components/hr-employees'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'
import { listEmployees, listReaders, listUnknownCards } from '@/modules/hr/employees'

// HR → Employees: each employee's login, code, card, shift and joining date; cards tapped that belong to nobody yet;
// and the card readers of the branch. The tab lives in the address (?tab=employees | cards | readers).
export default async function Page({ searchParams }: { searchParams: Promise<{ tab?: string; branch?: string }> }) {
  const { actor, isSuper, branches, ok } = await requirePage('Employees')
  const sp = await searchParams
  const can = {
    create: ok('create', 'staff'), update: ok('update', 'staff'), leave: ok('leave', 'staff'), active: ok('delete', 'staff'), readers: ok('assign', 'staff'), pii: ok('pii', 'staff'),
  }
  const tab = sp.tab === 'cards' || (sp.tab === 'readers' && can.readers) ? sp.tab : 'employees'
  const branchId = isSuper ? sp.branch || actor.branchId || '' : actor.branchId ?? ''
  const d = await withTenant(actor, async (tx) => ({
    employees: await listEmployees(tx, actor, { branchId: isSuper ? sp.branch || null : null }),
    cards: await listUnknownCards(tx, actor),
    readers: can.readers ? await listReaders(tx, actor) : [],
  }))
  return (
    <HrEmployeesPanel
      tab={tab} employees={d.employees} cards={d.cards} readers={d.readers} today={todayIST()}
      isSuper={isSuper} branchId={branchId} branchFilter={isSuper ? sp.branch ?? '' : ''} branches={isSuper ? branches.map((b) => ({ id: b.id, name: b.name })) : []} can={can}
    />
  )
}
