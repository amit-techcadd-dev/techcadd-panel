import { requestLeadBackAction } from '@/app/actions'
import { AppError, body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app: "Ask back" — the counselor it was moved from asks the RM team for it: { kind, id, note }.
export const POST = staffRoute('Transferred Leads', async ({ req }) => {
  const b = await body(req)
  if (b.kind !== 'call' && b.kind !== 'enquiry') throw new AppError(400, 'Lead not found')
  return unwrap(await requestLeadBackAction({ kind: b.kind, id: String(b.id ?? ''), note: String(b.note ?? '') }))
})
