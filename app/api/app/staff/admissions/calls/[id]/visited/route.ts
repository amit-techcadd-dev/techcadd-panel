import { eq } from 'drizzle-orm'
import { promoteCallAction } from '@/app/actions'
import { enquiries } from '@/lib/db/schema'
import { withTenant } from '@/lib/db/withTenant'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

const s = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)

// Staff app: "Mark visited" on a random call (the panel's "Visited — make enquiry"): the person came to the branch, so
// the call becomes a visited enquiry. { departmentId, classModeId?, visitedAt? }. The panel's own action checks the
// tick and the input; the new enquiry's id is sent back so the app can open it (to register or ask for it).
export const POST = staffRoute<{ id: string }>('Random Call', async ({ req, ctx, params }) => {
  const b = await body(req)
  const enquiryNo = unwrap(await promoteCallAction(params.id, s(b.departmentId), s(b.classModeId), s(b.visitedAt)))
  const [e] = enquiryNo ? await withTenant(ctx.actor, (tx) => tx.select({ id: enquiries.id }).from(enquiries).where(eq(enquiries.enquiryNo, enquiryNo))) : []
  return { enquiryNo: enquiryNo ?? null, enquiryId: e?.id ?? null }
})
