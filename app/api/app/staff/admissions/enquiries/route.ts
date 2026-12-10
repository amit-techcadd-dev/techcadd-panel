import { eq } from 'drizzle-orm'
import { createEnquiryAction } from '@/app/actions'
import { enquiries } from '@/lib/db/schema'
import { withTenant } from '@/lib/db/withTenant'
import type { CreateEnquiryInput } from '@/modules/enquiries/validators'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'
import { anyPage } from '../shared'

export const dynamic = 'force-dynamic'

// Staff app: "Add visited enquiry" (Enquiry page) and "Add lead" (Leads page): the same body as the panel's form
// (components/enquiries-panel.tsx EnquiryForm → createEnquiryAction): { person, lead, occupation?, sourceId,
// departmentId?, courseId?, classModeId?, courseFee?, proposedFee?, followUpDate?, expectedJoinDate?, remarks? }.
// The panel's own action checks the tick, the branch and every field. Sends back the new enquiry's no. and id.
export const POST = staffRoute(null, async ({ req, ctx }) => {
  anyPage(ctx, ['Enquiry', 'Leads'])
  const b = await body(req)
  const r = unwrap(await createEnquiryAction(b as CreateEnquiryInput))
  const [e] = r?.enquiryNo ? await withTenant(ctx.actor, (tx) => tx.select({ id: enquiries.id }).from(enquiries).where(eq(enquiries.enquiryNo, r.enquiryNo))) : []
  return { enquiryNo: r?.enquiryNo ?? null, existingPerson: !!r?.existingPerson, id: e?.id ?? null }
})
