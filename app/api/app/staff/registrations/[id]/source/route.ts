import { registrationSourceAction, setRegistrationSourceAction } from '@/app/actions'
import { REG_ORIGINS, type RegOrigin } from '@/modules/registrations/validators'
import { AppError, body, unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Edit details → Enquiry source (as the panel's Edit details window; "Edit details" tick).
// GET: { regNo, enquiryNo, sourceId, source, options } — what is set, and the sources to pick from when it is not.
export const GET = staffRoute<{ id: string }>('Registration', async ({ params }) => {
  const d = unwrap(await registrationSourceAction(params.id))
  if (!d) throw new AppError(404, 'Registration not found', 'not_found')
  return plain(d)
})

// Body: { sourceId, kind?: 'link' | 'call' | 'lead' | 'walkin' } — sets the source of a student registered without one.
// With no lead yet, kind says how they came and a lead (and a random call, for one) is made, marked Joined.
export const POST = staffRoute<{ id: string }>('Registration', async ({ req, params }) => {
  const b = await body(req)
  const kind = (REG_ORIGINS as readonly string[]).includes(String(b.kind)) ? (b.kind as RegOrigin) : null
  return plain(unwrap(await setRegistrationSourceAction(params.id, { sourceId: String(b.sourceId ?? ''), kind })) ?? null)
})
