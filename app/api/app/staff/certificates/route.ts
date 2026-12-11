import { withTenant } from '@/lib/db/withTenant'
import { certificateDesk } from '@/modules/certificates/documents'
import { mayRequestPrinting } from '@/modules/certificates/edit'
import { mayRevokeCertificate, skipsAccounts } from '@/modules/certificates/service'
import { todayIST } from '@/modules/fees/plan'
import { AppError } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Certificate Requests (?list=requests) and Issue Certificate (?list=issue): the panel's certificate desk,
// same service and rules. The page asked for must be open to the person (each list is its own page in the panel).
// Filters as the panel's address: ?q=&stage=&fee=&period=&course=&dept=
export const GET = staffRoute(null, async ({ ctx: { actor, ok, isSuper, modules }, url }) => {
  const sp = url.searchParams
  const list = sp.get('list') === 'issue' ? 'issue' : 'requests'
  if (!modules.includes(list === 'issue' ? 'Issue Certificate' : 'Certificate Requests')) throw new AppError(403, 'Your role does not open this page.', 'forbidden')
  const period = sp.get('period')
  const filters = {
    q: (sp.get('q') ?? '').trim().slice(0, 80), stage: (sp.get('stage') ?? '').slice(0, 20), fee: (sp.get('fee') ?? '').slice(0, 10),
    period: period === 'this' || period === 'next' ? period : '', from: '', to: '', course: (sp.get('course') ?? '').slice(0, 36), dept: (sp.get('dept') ?? '').slice(0, 36),
  }
  const d = await withTenant(actor, (tx) => certificateDesk(tx, actor, { list, ...filters, today: todayIST(), branchId: actor.branchId }))
  return plain({
    list, ...d, showBranch: isSuper && !actor.branchId,
    can: {
      request: ok('create', 'certificate'), clear: ok('clear', 'certificate'), issue: ok('approve', 'certificate'), reject: ok('reject', 'certificate'),
      skipAccounts: ok('approve', 'certificate') && skipsAccounts(actor), revoke: mayRevokeCertificate(actor),
      // "Request printing" (POST certificates/print-request/{certificateId}) on an issued row without printRequest
      requestPrinting: mayRequestPrinting(actor),
    },
  })
})
