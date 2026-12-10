import { withTenant } from '@/lib/db/withTenant'
import { cachedCatalogs } from '@/modules/catalog/service'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'
import { anyPage } from '../shared'

export const dynamic = 'force-dynamic'

// Staff app: what the "Log call", "Add lead / visited enquiry" and edit forms pick from: the panel's own catalogs
// (cachedCatalogs, as the Random Call, Leads and Enquiry pages hand their forms), the ticks those pages hand their
// screens, and whether a branch must be picked first (head office working in "All branches" cannot add).
export const GET = staffRoute(null, async ({ ctx }) => {
  anyPage(ctx, ['Random Call', 'Leads', 'My Leads', 'Enquiry', 'Enquiry Update', 'Web Leads'])
  const { actor, ok } = ctx
  const catalogs = await withTenant(actor, (tx) => cachedCatalogs(tx))
  return plain({
    catalogs,
    needsBranch: !actor.branchId,
    can: {
      createCall: ok('create', 'call'), updateCall: ok('update', 'call'), followupCall: ok('followup', 'call'),
      createEnquiry: ok('create', 'enquiry'), updateEnquiry: ok('update', 'enquiry'), enquiryFee: ok('fee', 'enquiry'),
    },
  })
})
