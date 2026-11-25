export const dynamic = 'force-dynamic'
import { LateRulesPage } from '@/components/hr-late-rules'
import { withTenant } from '@/lib/db/withTenant'
import { requirePage } from '@/lib/panel/base'
import { listEmployees } from '@/modules/hr/employees'
import { lateRulesOf } from '@/modules/hr/payroll'

// HR → Late Rules (payroll:update): what being late costs, branch by branch - e.g. 1-3 minutes nothing, 4-15 minutes
// 15 minutes' pay, more than 15 half a day - for everyone or the employees picked. The same rules as Payroll → Late rules.
export default async function Page({ searchParams }: { searchParams: Promise<{ branch?: string }> }) {
  const { actor, isSuper, branches } = await requirePage('Late Rules')
  const sp = await searchParams
  const branchId = isSuper ? sp.branch || actor.branchId || branches[0]?.id || '' : actor.branchId ?? ''
  const d = branchId ? await withTenant(actor, async (tx) => ({
    rules: await lateRulesOf(tx, branchId),
    people: (await listEmployees(tx, actor, { branchId })).filter((e) => e.isActive).map((e) => ({ userId: e.userId, name: e.name, empCode: e.empCode })),
  })) : { rules: [], people: [] }
  return <LateRulesPage branchId={branchId} isSuper={isSuper} branches={isSuper ? branches.map((b) => ({ id: b.id, name: b.name })) : []} rules={d.rules} people={d.people} />
}
