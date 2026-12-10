import { eq } from 'drizzle-orm'
import { updateLeadAction } from '@/app/actions'
import { enquiries } from '@/lib/db/schema'
import { withTenant } from '@/lib/db/withTenant'
import { cachedCatalogs } from '@/modules/catalog/service'
import { enquiryTimeline, listEnquiries } from '@/modules/enquiries/service'
import { manualNext } from '@/modules/enquiries/status'
import { AppError, body, unwrap } from '@/modules/portal/app-api'
import type { UpdateLeadInput } from '@/modules/enquiries/validators'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Staff app: one lead, as the panel's View dialog shows it (components/enquiries-panel.tsx LeadView): the row the
// list has, its follow-up history, the statuses it may move to by hand and the not-joined reasons.
// The row comes from the list service itself (found by its lead no.), so it carries the very same fields and the
// same rules decide whether it can be seen: someone with only My Leads sees only the leads assigned to them.
export const GET = staffRoute<{ id: string }>(null, async ({ ctx, params }) => {
  if (!ctx.modules.includes('My Leads') && !ctx.modules.includes('Leads')) throw new AppError(403, 'Your role does not open this page.', 'forbidden')
  if (!UUID.test(params.id)) throw new AppError(404, 'Lead not found', 'not_found')
  const { actor, ok } = ctx
  const readAll = ok('read', 'enquiry')
  const d = await withTenant(actor, async (tx) => {
    const [e] = await tx.select({ no: enquiries.enquiryNo }).from(enquiries).where(eq(enquiries.id, params.id))
    if (!e) return null
    const list = await listEnquiries(tx, actor, { query: { q: e.no }, mine: !readAll, limit: 10 })
    const row = list.rows.find((r) => r.id === params.id)
    if (!row) return null
    // the history needs the enquiry read tick (as the View dialog's): without it the lead shows without its history
    const history = readAll ? await enquiryTimeline(tx, actor, row.id) : null
    const { notJoinedReasons } = await cachedCatalogs(tx)
    return { row, history, notJoinedReasons }
  })
  if (!d) throw new AppError(404, 'Lead not found', 'not_found')
  return plain({
    lead: d.row, history: d.history, next: manualNext(d.row.status), notJoinedReasons: d.notJoinedReasons,
    can: { followup: ok('followup', 'enquiry'), status: ok('status', 'enquiry'), register: ok('create', 'registration'), reqreg: ok('reqreg', 'enquiry'), take: ok('take', 'lead'), update: ok('update', 'enquiry'), fee: ok('fee', 'enquiry') },
  })
})

// Edit a lead (the panel's Edit → Lead details, components/enquiries-panel.tsx LeadForm): { lead, basics? } — the
// person, source, course and fees, and the lead details. The panel's own action checks the update tick (and the fee
// tick when the fees change).
export const PATCH = staffRoute<{ id: string }>(null, async ({ req, ctx, params }) => {
  if (!ctx.modules.includes('My Leads') && !ctx.modules.includes('Leads')) throw new AppError(403, 'Your role does not open this page.', 'forbidden')
  const b = await body(req)
  return unwrap(await updateLeadAction({ ...(b as Omit<UpdateLeadInput, 'enquiryId'>), enquiryId: params.id }))
})
