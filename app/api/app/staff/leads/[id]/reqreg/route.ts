import { cancelRegistrationRequestAction, requestRegistrationAction, requestRegistrationFormAction } from '@/app/actions'
import { AppError, body, unwrap } from '@/modules/portal/app-api'
import { staffRoute, type StaffCtx } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app: "Request registration" on a lead (components/reg-requests.tsx): a telecaller asks a counselor of the
// branch to register the student; the admission then counts for them in Team Progress. The panel's own actions
// check the tick and the lead.
const leadsPage = (ctx: StaffCtx) => {
  if (!ctx.modules.includes('My Leads') && !ctx.modules.includes('Leads')) throw new AppError(403, 'Your role does not open this page.', 'forbidden')
}

// The form: the branch and its counselors ({ branch, counselors: [{ id, name }] }).
export const GET = staffRoute<{ id: string }>(null, async ({ ctx, params }) => {
  leadsPage(ctx)
  return unwrap(await requestRegistrationFormAction(params.id))
})

// { counselorId? (none = any counselor of the branch), note? }
export const POST = staffRoute<{ id: string }>(null, async ({ req, ctx, params }) => {
  leadsPage(ctx)
  const b = await body(req)
  const s = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
  return unwrap(await requestRegistrationAction({ enquiryId: params.id, counselorId: s(b.counselorId), note: s(b.note) }))
})

// The one who asked takes it back.
export const DELETE = staffRoute<{ id: string }>(null, async ({ ctx, params }) => {
  leadsPage(ctx)
  return unwrap(await cancelRegistrationRequestAction(params.id))
})
