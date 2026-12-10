import { withTenant } from '@/lib/db/withTenant'
import { overdues } from '@/modules/overdues/service'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'
import { oneOf, param } from '../shared'

export const dynamic = 'force-dynamic'

// Staff app → Overdues (app/(panel)/overdues): leads past their follow-up date and fees past their installment date,
// by the page's own service (the branch is the one worked in, as picked in the app). ?tab=leads|fees ·
// level=owner|manager|head_office · age=1-7|8-30|31-90|90+ · kind=enquiry|call · mine=1 · q=
export const GET = staffRoute('Overdues', async ({ ctx, url }) => {
  const { actor, isSuper, ok } = ctx
  const filters = {
    tab: oneOf(param(url, 'tab'), ['leads', 'fees'] as const),
    level: oneOf(param(url, 'level'), ['owner', 'manager', 'head_office'] as const),
    age: oneOf(param(url, 'age'), ['1-7', '8-30', '31-90', '90+'] as const),
    kind: oneOf(param(url, 'kind'), ['enquiry', 'call'] as const),
    mine: param(url, 'mine') === '1' ? '1' : '',
    branch: '',
    q: param(url, 'q', 80),
  }
  const data = await withTenant(actor, (tx) => overdues(tx, actor, filters))
  return plain({ ...data, showBranch: isSuper && !actor.branchId, role: isSuper ? 'headOffice' : ok('read', 'overdue') ? 'manager' : null })
})
